# T-029: offline comparison, no providers, remote backend or AWS resources.
terraform {
  required_version = ">= 1.9.5, < 2.0.0"
}

variable "storage_gib" {
  description = "Approved initial gp3 split in GiB. Capacity still requires measurement."
  type = object({
    boot = number
    data = number
  })
  default  = { boot = 10, data = 10 }
  nullable = false
  validation {
    condition     = alltrue([for n in values(var.storage_gib) : try(n >= 1 && n <= 65536 && n == floor(n), false)])
    error_message = "Each gp3 size must be an integer between 1 and 65536 GiB."
  }
}

variable "public_ipv4" {
  description = "One public IPv4 on the API host for the full month. Database standby remains private."
  type        = bool
  default     = false
  nullable    = false
}

variable "additional_usd" {
  description = "Monthly USD per design including tax, backups, transfer, trials, logging, CPU credits, network and all remaining charges. Missing entries are unknown."
  type        = map(number)
  default     = {}
  nullable    = false
  validation {
    condition = alltrue([for name, amount in var.additional_usd :
      contains(["single", "mirror_one_host", "ebs_multi_az", "pg_sync_pair", "rds_multi_az"], name) &&
      try(amount >= 0 && tonumber(format("%.6f", amount)) == amount, false)
    ])
    error_message = "Use known designs and nonnegative amounts with at most six decimal places. Omit unknown costs."
  }
}

locals {
  # Linux On-Demand, us-east-1, 2026-12-17. SKU references in PRESUPUESTO-Y-GATES.md.
  hours     = 744
  limit_usd = 18
  rates     = { for key, price in jsondecode(file("${path.module}/catalog.json")).prices : key => price.usd }
  host      = local.hours * local.rates.t4g_small + var.storage_gib.boot * local.rates.gp3
  disk      = var.storage_gib.data * local.rates.gp3
  ingress   = var.public_ipv4 ? local.rates.ipv4 * local.hours : 0
  subtotal = {
    single          = local.host + local.disk
    mirror_one_host = local.host + 2 * local.disk
    ebs_multi_az    = local.host + var.storage_gib.data * local.rates.gp3_multi_az
    pg_sync_pair    = 2 * (local.host + local.disk)
    rds_multi_az    = local.host + local.hours * local.rates.rds_pg_multi_az + max(20, var.storage_gib.data) * local.rates.rds_gp3_multi
  }
  # Normalize the sum to the precision accepted above before comparing with the cap.
  known = { for k, base in local.subtotal : k => tonumber(format("%.6f", base + local.ingress + lookup(var.additional_usd, k, 0))) }
}

output "comparison" {
  description = "Monthly USD for the model. A subtotal below the ceiling never authorizes deployment."
  value = { for name, amount in local.known : name => {
    minimum_usd      = amount
    remaining_usd    = tonumber(format("%.6f", local.limit_usd - amount))
    other_costs_set  = contains(keys(var.additional_usd), name)
    assessment       = amount > local.limit_usd ? "over_cap" : (contains(keys(var.additional_usd), name) ? "review_required" : "incomplete")
    deployment_ready = false
  } }
}
