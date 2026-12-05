$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$taskDirectory = Join-Path $repoRoot 'docs/gobierno/tareas'
$planPath = Join-Path $repoRoot 'docs/gobierno/PLAN-MAESTRO.md'
$tracePath = Join-Path $repoRoot 'docs/gobierno/TRAZABILIDAD-AP.md'
$catalogPath = Join-Path $repoRoot 'docs/backend/AUTORIZACIONES-PRUEBAS.md'
$errors = [System.Collections.Generic.List[string]]::new()

$taskFiles = @(Get-ChildItem -LiteralPath $taskDirectory -File -Filter '*.md')
$documentIds = @($taskFiles | ForEach-Object BaseName | Sort-Object)
$planText = Get-Content -LiteralPath $planPath -Encoding utf8 -Raw
$planRows = [regex]::Matches(
  $planText,
  '(?m)^\|\s*\[([A-Z0-9]+(?:-T)?)\]\(tareas/([^)]+)\)\s*\|[^|]*\|[^|]*\|([^|]*)\|'
)
$planIds = @($planRows | ForEach-Object { $_.Groups[1].Value } | Sort-Object)

if ($documentIds.Count -ne 27) { $errors.Add("Expected 27 task documents, found $($documentIds.Count).") }
if ($planIds.Count -ne 27) { $errors.Add("Expected 27 plan rows, found $($planIds.Count).") }
if (@(Compare-Object $documentIds $planIds).Count -gt 0) {
  $errors.Add('Task document IDs and plan row IDs differ.')
}

$subtaskIds = @(
  foreach ($file in $taskFiles) {
    foreach ($line in Get-Content -LiteralPath $file.FullName -Encoding utf8) {
      if ($line -match '^\s*([A-Z0-9]+(?:-T)?\.\d{2})\.') { $Matches[1] }
    }
  }
)
$duplicateSubtasks = @($subtaskIds | Group-Object | Where-Object Count -gt 1)
$invalidSubtaskPrefixes = @(
  $subtaskIds | Where-Object { ($_ -replace '\.\d{2}$', '') -notin $documentIds }
)
$subtaskSequenceGaps = [System.Collections.Generic.List[string]]::new()
foreach ($taskId in $documentIds) {
  $actual = @($subtaskIds | Where-Object { $_ -like "$taskId.*" } | Sort-Object)
  $expected = @(
    for ($number = 1; $number -le $actual.Count; $number++) {
      '{0}.{1:D2}' -f $taskId, $number
    }
  )
  if (@(Compare-Object $actual $expected).Count -gt 0) {
    $subtaskSequenceGaps.Add($taskId)
  }
}
if ($subtaskIds.Count -ne 142) { $errors.Add("Expected 142 subtasks, found $($subtaskIds.Count).") }
if ($duplicateSubtasks.Count -gt 0) { $errors.Add('Duplicate subtask IDs were found.') }
if ($invalidSubtaskPrefixes.Count -gt 0) { $errors.Add('A subtask references a missing task document.') }
if ($subtaskSequenceGaps.Count -gt 0) { $errors.Add('Subtask numbering has gaps or unexpected IDs.') }

$dependencies = @{}
foreach ($row in $planRows) {
  $taskId = $row.Groups[1].Value
  $dependencies[$taskId] = @(
    [regex]::Matches($row.Groups[3].Value, '[A-Z0-9]+(?:-T)?') |
      ForEach-Object Value
  )
}
$missingDependencies = @(
  foreach ($taskId in $dependencies.Keys) {
    foreach ($dependency in $dependencies[$taskId]) {
      if ($dependency -notin $planIds) { "$taskId->$dependency" }
    }
  }
)
if ($missingDependencies.Count -gt 0) { $errors.Add('A dependency references a missing task.') }

$indegree = @{}
$children = @{}
foreach ($taskId in $planIds) {
  $indegree[$taskId] = @($dependencies[$taskId]).Count
  $children[$taskId] = @()
}
foreach ($taskId in $planIds) {
  foreach ($dependency in $dependencies[$taskId]) {
    $children[$dependency] = @($children[$dependency]) + @($taskId)
  }
}
$ready = [System.Collections.Generic.Queue[string]]::new()
foreach ($taskId in $planIds) {
  if ($indegree[$taskId] -eq 0) { $ready.Enqueue($taskId) }
}
$visited = 0
while ($ready.Count -gt 0) {
  $taskId = $ready.Dequeue()
  $visited++
  foreach ($child in $children[$taskId]) {
    $indegree[$child]--
    if ($indegree[$child] -eq 0) { $ready.Enqueue($child) }
  }
}
$hasDependencyCycle = $visited -ne $planIds.Count
if ($hasDependencyCycle) { $errors.Add('The task dependency graph contains a cycle.') }

$traceText = Get-Content -LiteralPath $tracePath -Encoding utf8 -Raw
$ranges = [regex]::Matches($traceText, '(?m)^\|\s*AP(\d+)[\u2013-]AP(\d+)\s*\|')
$tracedIds = @(
  foreach ($range in $ranges) {
    $first = [int]$range.Groups[1].Value
    $last = [int]$range.Groups[2].Value
    for ($id = $first; $id -le $last; $id++) { $id }
  }
)
$catalogText = Get-Content -LiteralPath $catalogPath -Encoding utf8 -Raw
$catalogIds = @(
  [regex]::Matches($catalogText, '(?m)^\|\s*AP0*(\d+)\s*\|') |
    ForEach-Object { [int]$_.Groups[1].Value }
)
$duplicateCatalogIds = @($catalogIds | Group-Object | Where-Object Count -gt 1)
$duplicateTracedIds = @($tracedIds | Group-Object | Where-Object Count -gt 1)
$catalogUnique = @($catalogIds | Sort-Object -Unique)
$tracedUnique = @($tracedIds | Sort-Object -Unique)
$expectedApIds = @(1..1228)
$catalogMissingExpected = @($expectedApIds | Where-Object { $_ -notin $catalogUnique })
$catalogOutsideExpected = @($catalogUnique | Where-Object { $_ -lt 1 -or $_ -gt 1228 })
$traceMissingExpected = @($expectedApIds | Where-Object { $_ -notin $tracedUnique })
$traceOutsideExpected = @($tracedUnique | Where-Object { $_ -lt 1 -or $_ -gt 1228 })
$catalogMissingFromTrace = @($catalogUnique | Where-Object { $_ -notin $tracedUnique })
$traceIdsOutsideCatalog = @($tracedUnique | Where-Object { $_ -notin $catalogUnique })
if ($catalogIds.Count -ne 1228 -or $catalogUnique.Count -ne 1228) {
  $errors.Add("Expected 1,228 unique AP catalog entries, found $($catalogUnique.Count).")
}
if ($tracedIds.Count -ne 1228 -or $tracedUnique.Count -ne 1228) {
  $errors.Add("Expected the trace ranges to cover 1,228 unique AP IDs, found $($tracedUnique.Count).")
}
if ($duplicateCatalogIds.Count -gt 0 -or $duplicateTracedIds.Count -gt 0) {
  $errors.Add('Duplicate AP IDs or overlapping trace ranges were found.')
}
if ($catalogMissingExpected.Count -gt 0 -or $catalogOutsideExpected.Count -gt 0 -or
  $traceMissingExpected.Count -gt 0 -or $traceOutsideExpected.Count -gt 0) {
  $errors.Add('The AP catalog or trace matrix does not cover exactly AP01 through AP1228.')
}
if ($catalogMissingFromTrace.Count -gt 0 -or $traceIdsOutsideCatalog.Count -gt 0) {
  $errors.Add('The AP catalog and trace matrix contain different ID sets.')
}

$result = [ordered]@{
  passed = $errors.Count -eq 0
  taskDocuments = $documentIds.Count
  planRows = $planIds.Count
  taskIdsMatch = @(Compare-Object $documentIds $planIds).Count -eq 0
  subtasks = $subtaskIds.Count
  uniqueSubtasks = @($subtaskIds | Sort-Object -Unique).Count
  duplicateSubtasks = $duplicateSubtasks.Count
  taskSubtaskSequencesWithGaps = $subtaskSequenceGaps.Count
  missingDependencies = $missingDependencies.Count
  dependencyCycle = $hasDependencyCycle
  apCatalogEntries = $catalogIds.Count
  uniqueApCatalogIds = $catalogUnique.Count
  traceRanges = $ranges.Count
  tracedApIds = $tracedIds.Count
  uniqueTracedApIds = $tracedUnique.Count
  missingExpectedApIds = $catalogMissingExpected.Count + $traceMissingExpected.Count
  apIdsOutsideExpectedRange = $catalogOutsideExpected.Count + $traceOutsideExpected.Count
  apCatalogTraceMismatch = $catalogMissingFromTrace.Count + $traceIdsOutsideCatalog.Count
  errors = @($errors)
}
$result | ConvertTo-Json -Depth 4
if ($errors.Count -gt 0) { exit 1 }
