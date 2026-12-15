-- Experimento aislado: una sola clave de estado y metadatos terminales sin payload.
-- KEYS[1] es el espacio privado; ARGV[1] operación. No usar en producción.
local base = KEYS[1]
local op = ARGV[1]
local function valid(v) return type(v) == 'string' and #v >= 1 and #v <= 64 and string.match(v, '^[%w_-]+$') end
if #KEYS ~= 1 or not valid(base) then return {'ERROR', 'input'} end
local function nowms() local t = redis.call('TIME'); return tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000) end
local function terminal(j, status, ended, now)
  local ttl = ended + 900000 - now
  if ttl > 0 then
    redis.call('SET', base .. ':terminal:' .. j.id, cjson.encode({id=j.id, account=j.account, status=status, ended=ended}), 'PX', ttl)
  end
end
local raw = redis.call('GET', base)
if op == 'init' then
  if raw or not valid(ARGV[2]) or #ARGV[2] > 40 then return {'ERROR', 'already_initialized_or_input'} end
  redis.call('SET', base, cjson.encode({epoch=ARGV[2], seq=0, queue={}, active=false, policy='unset'}))
  return {'OK'}
end
if not raw then return {'ERROR', 'uninitialized'} end
local ok, s = pcall(cjson.decode, raw)
if not ok or type(s) ~= 'table' or not valid(s.epoch) or type(s.seq) ~= 'number' or type(s.queue) ~= 'table' or #s.queue > 20 or (s.active ~= false and type(s.active) ~= 'table') then return {'ERROR', 'corrupt'} end
if #s.epoch > 40 or s.seq < 0 or s.seq > 1000000000 or s.seq ~= math.floor(s.seq) or (s.policy ~= 'unset' and s.policy ~= 'fifo' and s.policy ~= 'turn') then return {'ERROR','corrupt'} end
local seen, counts = {}, {}
for _, j in ipairs(s.queue) do
  if type(j) ~= 'table' or not valid(j.id) or not valid(j.account) or type(j.admitted) ~= 'number' or seen[j.id] then return {'ERROR','corrupt'} end
  seen[j.id] = true; counts[j.account] = (counts[j.account] or 0) + 1
  if counts[j.account] > 5 then return {'ERROR','corrupt'} end
end
if s.active then
  local a = s.active
  if not valid(a.id) or not valid(a.account) or seen[a.id] or type(a.started) ~= 'number' or not valid(a.generation) or (a.status ~= 'running' and a.status ~= 'canceling' and a.status ~= 'timeout' and a.status ~= 'interrupted') then return {'ERROR','corrupt'} end
end
local now = nowms()
local function save() redis.call('SET', base, cjson.encode(s)) end
local function sweep()
  local q = {}
  for _, j in ipairs(s.queue) do
    local deadline = j.admitted + 60000
    if now >= deadline then
      terminal(j, 'expired', deadline, now)
      seen[j.id] = nil
    else
      q[#q+1] = j
    end
  end
  s.queue = q
  if s.active and s.active.status == 'running' and now - s.active.started >= 60000 then s.active.status = 'timeout' end
end
if op == 'admit' then
  local id, account = ARGV[2], ARGV[3]
  if not valid(id) or not valid(account) then return {'ERROR','input'} end
  sweep()
  if seen[id] or (s.active and s.active.id == id) or redis.call('EXISTS', base .. ':terminal:' .. id) == 1 then save(); return {'ERROR','duplicate'} end
  local n = 0; for _, j in ipairs(s.queue) do if j.account == account then n = n + 1 end end
  if #s.queue >= 20 or n >= 5 then save(); return {'REJECTED','quota'} end
  s.queue[#s.queue+1] = {id=id, account=account, admitted=now}; save(); return {'OK'}
elseif op == 'promote' then
  local policy = ARGV[2]
  if policy ~= 'fifo' and policy ~= 'turn' then return {'ERROR','input'} end
  if s.policy ~= 'unset' and s.policy ~= policy then return {'ERROR','policy_changed'} end
  sweep()
  if s.active then save(); return {'BLOCKED',s.active.status} end
  if #s.queue == 0 then save(); return {'EMPTY'} end
  if s.seq >= 1000000000 then save(); return {'ERROR','sequence_exhausted'} end
  local j = table.remove(s.queue, 1)
  if policy == 'turn' then
    -- Los pendientes de la cuenta atendida vuelven al final en orden de llegada.
    local next_queue, served = {}, {}
    for _, queued in ipairs(s.queue) do
      local target = queued.account == j.account and served or next_queue
      target[#target+1] = queued
    end
    for _, queued in ipairs(served) do next_queue[#next_queue+1] = queued end
    s.queue = next_queue
  end
  s.seq = s.seq + 1; s.policy = policy
  j.started = now; j.status = 'running'; j.generation = s.epoch .. '_' .. tostring(s.seq)
  s.active = j; save(); return {'OK',j.id,j.generation}
elseif op == 'cancel' then
  local id = ARGV[2]; if not valid(id) then return {'ERROR','input'} end
  sweep()
  for i, j in ipairs(s.queue) do
    if j.id == id then table.remove(s.queue, i); terminal(j, 'canceled', now, now); save(); return {'OK','canceled'} end
  end
  if s.active and s.active.id == id then
    if s.active.status == 'running' then s.active.status = 'canceling' end
    save(); return {'OK',s.active.status}
  end
  save(); return {'MISSING'}
elseif op == 'finish' then
  local id, generation, stopped = ARGV[2], ARGV[3], ARGV[4]
  if not valid(id) or not valid(generation) or stopped ~= 'stopped' then return {'ERROR','input'} end
  sweep()
  local a = s.active
  if not a or a.id ~= id or a.generation ~= generation then save(); return {'ERROR','fence'} end
  local result = a.status == 'running' and 'completed' or (a.status == 'canceling' and 'canceled' or a.status)
  terminal(a, result, now, now); s.active = false; save(); return {'OK',result}
elseif op == 'restart' then
  -- Requiere un supervisor externo: no acredita cese ni reinicializa Redis perdido.
  if not valid(ARGV[2]) or #ARGV[2] > 40 or ARGV[2] == s.epoch then return {'ERROR','input'} end
  sweep()
  for _, j in ipairs(s.queue) do terminal(j, 'interrupted', now, now) end
  s.queue = {}; s.epoch = ARGV[2]; s.seq = 0
  if s.active then s.active.status = 'interrupted' end
  save(); return {'OK'}
elseif op == 'sweep' then sweep(); save(); return {'OK'}
elseif op == 'state' then
  -- La lectura no renueva TTL ni plazos; el consumidor debe autorizarla externamente.
  return {'OK', raw}
end
return {'ERROR','operation'}
