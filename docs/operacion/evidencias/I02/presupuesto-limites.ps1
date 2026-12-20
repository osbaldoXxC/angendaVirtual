[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$module = (Resolve-Path (Join-Path $PSScriptRoot '../../../../infra/terraform/agenda/continuity')).Path
$work = Join-Path ([IO.Path]::GetTempPath()) ('agenda-i02-budget-' + [Guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($work) | Out-Null
$previousData = $env:TF_DATA_DIR
$previousAutomation = $env:TF_IN_AUTOMATION
$env:TF_DATA_DIR = $work
$env:TF_IN_AUTOMATION = '1'

function Invoke-BudgetTerraform {
  terraform "-chdir=$module" @args
  if ($LASTEXITCODE) {throw 'Falló Terraform en el ensayo de presupuesto'}
}

try {
  Invoke-BudgetTerraform init -backend=false -input=false -no-color | Out-Null
  $charges = @{
    web_s3 = 0.1; cloudfront = 0; backup_wal = 0.5; egress_updates = 0.1
    monitoring = 0.2; extra_cpu_io = 0; trials_recovery = 0.2; other_aws = 0
  }
  $cases = @(
    @{name = 'tax_unmeasured'; expected = 'incomplete'; total = $null}
    @{name = 'under_one_micro'; tax = 2.000799; expected = 'review_required'; total = 17.999999}
    @{name = 'exact_limit'; tax = 2.000800; expected = 'review_required'; total = 18}
    @{name = 'over_one_micro'; tax = 2.000801; expected = 'over_cap'; total = 18.000001}
  )
  $inputFile = Join-Path $work 'fixture.tfvars.json'
  $plan = Join-Path $work 'fixture.plan'
  foreach ($case in $cases) {
    $inputs = $charges.Clone()
    if ($case.ContainsKey('tax')) {$inputs.tax = $case.tax}
    @{selected_monthly_usd = $inputs} | ConvertTo-Json -Compress |
      Set-Content -LiteralPath $inputFile -Encoding utf8NoBOM
    Invoke-BudgetTerraform plan -input=false -refresh=false -lock=false -no-color "-var-file=$inputFile" "-out=$plan" | Out-Null
    $result = Invoke-BudgetTerraform show -json $plan | ConvertFrom-Json
    $budget = $result.planned_values.outputs.selected_budget.value
    $missing = @($budget.missing)
    if (
      $budget.assessment -ne $case.expected -or
      $budget.total_usd -ne $case.total -or
      $budget.deployment_ready -ne $false -or
      @($result.resource_changes).Where({$null -ne $_}).Count -ne 0 -or
      ($case.ContainsKey('tax') -and $missing.Count -ne 0) -or
      (!$case.ContainsKey('tax') -and ($missing.Count -ne 1 -or $missing[0] -ne 'tax'))
    ) {
      throw "Resultado del presupuesto inesperado en $($case.name)"
    }
    [ordered]@{
      scenario = $case.name
      assessment = $budget.assessment
      missing = $missing
      total_usd = $budget.total_usd
      remaining_usd = $budget.remaining_usd
      deployment_ready = $budget.deployment_ready
    } | ConvertTo-Json -Compress
  }
} finally {
  $env:TF_DATA_DIR = $previousData
  $env:TF_IN_AUTOMATION = $previousAutomation
  $resolved = (Resolve-Path -LiteralPath $work -ErrorAction SilentlyContinue).Path
  $temp = (Resolve-Path ([IO.Path]::GetTempPath())).Path.TrimEnd('\','/')
  if ($resolved -and (Split-Path -Parent $resolved) -eq $temp -and (Split-Path -Leaf $resolved) -match '^agenda-i02-budget-[a-f0-9]{32}$') {
    Remove-Item -LiteralPath $resolved -Recurse -Force
  }
}
