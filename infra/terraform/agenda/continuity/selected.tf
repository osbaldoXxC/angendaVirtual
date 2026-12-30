# Budget for the selected topology. The comparison inputs remain independent
# what-if scenarios, never an override of the operator's 10 + 10 GiB choice.
locals {
  selected_categories = toset([
    "web_s3", "cloudfront", "backup_wal", "egress_updates", "monitoring",
    "extra_cpu_io", "trials_recovery", "tax", "other_aws"
  ])
  selected_fixed = {
    ec2_t4g_small = local.hours * local.rates.t4g_small
    gp3_boot      = 10 * local.rates.gp3
    gp3_multi_az  = 10 * local.rates.gp3_multi_az
  }
  selected_base    = sum(values(local.selected_fixed))
  selected_missing = sort(tolist(setsubtract(local.selected_categories, keys(var.selected_monthly_usd))))
  selected_known   = tonumber(format("%.6f", local.selected_base + sum(concat([0], values(var.selected_monthly_usd)))))
}

variable "selected_monthly_usd" {
  description = "Monthly AWS costs outside the selected fixed base, in USD. Omit unmeasured categories. Use zero only for a verified zero charge."
  type        = map(number)
  default     = {}
  nullable    = false
  validation {
    condition = alltrue([for name, amount in var.selected_monthly_usd :
      contains(local.selected_categories, name) && try(amount >= 0 && tonumber(format("%.6f", amount)) == amount, false)
    ])
    error_message = "Use the selected budget categories, nonnegative amounts and at most six decimal places."
  }
}

output "selected_budget" {
  description = "Private EC2 with CloudFront VPC origin and S3 gateway endpoint. Excludes third-party charges. No deployment resources."
  value = {
    fixed_usd        = local.selected_fixed
    base_usd         = local.selected_base
    missing          = local.selected_missing
    minimum_usd      = local.selected_known
    total_usd        = length(local.selected_missing) == 0 ? local.selected_known : null
    remaining_usd    = tonumber(format("%.6f", local.limit_usd - local.selected_known))
    assessment       = local.selected_known > local.limit_usd ? "over_cap" : (length(local.selected_missing) == 0 ? "review_required" : "incomplete")
    deployment_ready = false
  }
}
