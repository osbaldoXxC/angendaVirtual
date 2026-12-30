run "private_baseline_separate_from_scenarios" {
  command = plan
  variables {
    public_ipv4    = true
    storage_gib    = { boot = 20, data = 20 }
    additional_usd = { ebs_multi_az = 7 }
  }
  assert {
    condition = (
      output.selected_budget.base_usd == 14.8992 && output.selected_budget.remaining_usd == 3.1008 &&
      length(output.selected_budget.missing) == 9 && output.selected_budget.total_usd == null &&
      output.selected_budget.assessment == "incomplete" && !output.selected_budget.deployment_ready
    )
    error_message = "A comparison must not change the selected baseline or fill missing costs."
  }
}

run "partial_breakdown_exceeds_cap" {
  command = plan
  variables { selected_monthly_usd = { backup_wal = 3.14964 } }
  assert {
    condition     = output.selected_budget.assessment == "over_cap" && output.selected_budget.total_usd == null && output.selected_budget.remaining_usd == -0.04884
    error_message = "Already over the cap even before tax and other unmeasured costs."
  }
}

run "inclusive_total_requires_review" {
  command = plan
  variables {
    # Synthetic boundary, not a quote.
    selected_monthly_usd = {
      web_s3       = 0.1, cloudfront = 0, backup_wal = 0.5, egress_updates = 0.1, monitoring = 0.2,
      extra_cpu_io = 0, trials_recovery = 0.2, tax = 2.0008, other_aws = 0
    }
  }
  assert {
    condition     = output.selected_budget.total_usd == 18 && output.selected_budget.assessment == "review_required" && !output.selected_budget.deployment_ready
    error_message = "Include taxes and trials and keep authorization independent."
  }
}

run "reject_misnamed_charge" {
  command = plan
  variables { selected_monthly_usd = { taxx = 2 } }
  expect_failures = [var.selected_monthly_usd]
}

run "reject_negative_charge" {
  command = plan
  variables { selected_monthly_usd = { web_s3 = -0.01 } }
  expect_failures = [var.selected_monthly_usd]
}
