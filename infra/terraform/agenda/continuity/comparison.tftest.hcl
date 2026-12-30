run "separate_failure_domains" {
  command = plan
  assert {
    condition = (
      output.comparison.single.minimum_usd == 14.0992 &&
      output.comparison.mirror_one_host.minimum_usd == 14.8992 &&
      output.comparison.ebs_multi_az.minimum_usd == 14.8992 &&
      output.comparison.pg_sync_pair.minimum_usd == 28.1984 &&
      output.comparison.rds_multi_az.minimum_usd == 41.7072
    )
    error_message = "Reconcile catalog prices and the gp3 split before using the comparison."
  }
  assert {
    condition = (
      output.comparison.single.assessment == "incomplete" &&
      output.comparison.ebs_multi_az.assessment == "incomplete" &&
      output.comparison.pg_sync_pair.assessment == "over_cap" &&
      output.comparison.rds_multi_az.assessment == "over_cap" &&
      alltrue([for row in output.comparison : !row.deployment_ready])
    )
    error_message = "Unpriced items must not imply permission to spend."
  }
}

run "public_ip_exhausts_margin" {
  command = plan
  variables { public_ipv4 = true }
  assert {
    condition     = output.comparison.single.minimum_usd == 17.8192 && output.comparison.ebs_multi_az.minimum_usd == 18.6192 && output.comparison.ebs_multi_az.assessment == "over_cap"
    error_message = "Charge the full month of IPv4 once for the API."
  }
}

run "inclusive_cap" {
  command = plan
  variables { additional_usd = { single = 3.9008, ebs_multi_az = 3.1108 } }
  assert {
    condition     = output.comparison.single.remaining_usd == 0 && output.comparison.single.assessment == "review_required" && !output.comparison.single.deployment_ready && output.comparison.ebs_multi_az.assessment == "over_cap"
    error_message = "Respect the inclusive 18 USD ceiling and keep approval separate."
  }
}

run "two_twenty_gib_volumes" {
  command = plan
  variables { storage_gib = { boot = 20, data = 20 } }
  assert {
    condition     = output.comparison.ebs_multi_az.minimum_usd == 17.2992 && output.comparison.pg_sync_pair.minimum_usd == 31.3984
    error_message = "Account for the boot disk separately from replicated data."
  }
}

run "reject_discount_as_negative_cost" {
  command = plan
  variables { additional_usd = { single = -1 } }
  expect_failures = [var.additional_usd]
}

run "reject_unknown_design" {
  command = plan
  variables { additional_usd = { typo = 12 } }
  expect_failures = [var.additional_usd]
}

run "reject_fractional_capacity" {
  command = plan
  variables { storage_gib = { boot = 8, data = 0.5 } }
  expect_failures = [var.storage_gib]
}

run "one_microdollar_over_cap" {
  command = plan
  variables { additional_usd = { single = 3.900801 } }
  assert {
    condition     = output.comparison.single.assessment == "over_cap" && output.comparison.single.remaining_usd == -0.000001
    error_message = "Do not round a budget overrun down to the ceiling."
  }
}

run "reject_unrepresented_precision" {
  command = plan
  variables { additional_usd = { single = 3.9008001 } }
  expect_failures = [var.additional_usd]
}

run "illustrative_previous_split" {
  command = plan
  variables { storage_gib = { boot = 8, data = 12 } }
  assert {
    condition     = output.comparison.ebs_multi_az.minimum_usd == 15.0592 && output.comparison.rds_multi_az.minimum_usd == 41.5472
    error_message = "Preserve the earlier illustrative split as an explicit scenario."
  }
}

run "wal_every_five_minutes" {
  command = plan
  variables {
    # 30 days of stored 16 MiB segments, 31 days of PUT requests.
    additional_usd = { ebs_multi_az = 30 * 288 * 16 / 1024 * 0.023 + 31 * 288 * 0.005 / 1000 }
  }
  assert {
    condition     = output.comparison.ebs_multi_az.minimum_usd == 18.04884 && output.comparison.ebs_multi_az.remaining_usd == -0.04884 && output.comparison.ebs_multi_az.assessment == "over_cap"
    error_message = "Continuous uncompressed WAL alone can exhaust the budget before taxes."
  }
}

run "compressed_fixture_is_not_a_quote" {
  command = plan
  variables {
    # Observed synthetic ARM64 files only. One PUT per object and 30 days retained.
    additional_usd = {
      ebs_multi_az = ceil(((30 * (288 * 162449 + 3230847) / 1073741824 * 0.023) + 31 * 289 * 0.005 / 1000) * 1000000) / 1000000
    }
  }
  assert {
    condition     = output.comparison.ebs_multi_az.minimum_usd == 14.976137 && output.comparison.ebs_multi_az.assessment == "review_required" && !output.comparison.ebs_multi_az.deployment_ready
    error_message = "Compression of synthetic files cannot authorize a deployment."
  }
}
