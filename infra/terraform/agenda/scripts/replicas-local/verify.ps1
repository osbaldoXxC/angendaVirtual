# This project has no published ports or persistent volumes. Use only its own IDs.
$ErrorActionPreference = 'Stop'
$project = 'agenda-t029-routing-' + [guid]::NewGuid().ToString('N').Substring(0,12)
$compose = @('compose','-p',$project,'-f',(Join-Path $PSScriptRoot 'compose.yaml'))
function Invoke-RoutingCompose {
    & docker @compose @args
    if ($LASTEXITCODE -ne 0) { throw 'Fallo del ensayo de distribución' }
}
function Invoke-RoutingProbe {
    Invoke-RoutingCompose exec -T @args
}
function Wait-ReplicaStatus([string]$status, [int]$restarts) {
    for($i=0;$i -lt 60;$i++){
        $observed = docker inspect --format '{{.State.Health.Status}} {{.RestartCount}}' $replica
        if($LASTEXITCODE -ne 0){ throw 'Réplica de laboratorio no disponible' }
        if($observed -eq "$status $restarts"){return}
        Start-Sleep -Milliseconds 500
    }
    throw "Estado inesperado de la réplica. Última observación $observed"
}
Invoke-RoutingCompose config --quiet
try {
    Invoke-RoutingCompose up --detach --pull never --no-build --wait --wait-timeout 60
    $replica=Invoke-RoutingCompose ps -q api-a
    if($replica -notmatch '^[a-f0-9]{64}$'){throw 'Identificador inesperado'}
    Wait-ReplicaStatus 'healthy' 0
    Invoke-RoutingProbe gateway node /lab/fixture.mjs sample 10 10 0
    Invoke-RoutingProbe api-a node /lab/fixture.mjs drain
    Wait-ReplicaStatus 'unhealthy' 0
    Invoke-RoutingProbe gateway node /lab/fixture.mjs sample 0 20 0
    Invoke-RoutingProbe api-b node /lab/fixture.mjs drain
    Invoke-RoutingProbe gateway node /lab/fixture.mjs sample 0 0 20
    Invoke-RoutingProbe api-b node /lab/fixture.mjs resume
    Invoke-RoutingProbe api-a node /lab/fixture.mjs crash
    Wait-ReplicaStatus 'healthy' 1
    Invoke-RoutingProbe gateway node /lab/fixture.mjs sample 10 10 0
    Write-Output 'T029_ROUTING_PASS unhealthy_restarts=0 exited_restarts=1'
} finally {
    Invoke-RoutingCompose down --timeout 5
}
