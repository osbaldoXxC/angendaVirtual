mock_provider "aws" {}

override_resource {
  target          = aws_vpc_endpoint.s3
  override_during = plan
  values          = { id = "vpce-00000000000000000" }
}

override_resource {
  target          = aws_iam_role.artifact_reader
  override_during = plan
  values          = { arn = "arn:aws:iam::000000000000:role/agenda-fixture-artifact-reader" }
}

run "private_architecture" {
  command = plan

  assert {
    condition = (
      aws_instance.api.instance_type == "t4g.small" &&
      !aws_instance.api.associate_public_ip_address &&
      aws_instance.api.metadata_options[0].http_tokens == "required" &&
      aws_instance.api.metadata_options[0].http_put_response_hop_limit == 1 &&
      aws_instance.api.root_block_device[0].encrypted &&
      aws_instance.api.root_block_device[0].volume_type == "gp3" &&
      aws_instance.api.root_block_device[0].volume_size == 10 &&
      length(aws_subnet.private) == 2 && length(aws_route_table_association.private) == 2 &&
      alltrue([for subnet in aws_subnet.private : !subnet.map_public_ip_on_launch]) &&
      one(aws_security_group.api.ingress).from_port == 443 &&
      one(aws_security_group.api.ingress).to_port == 443 &&
      length(one(aws_security_group.api.ingress).prefix_list_ids) == 1 &&
      one(aws_security_group.api.ingress).cidr_blocks == null &&
      one(aws_security_group.api.ingress).ipv6_cidr_blocks == null
    )
    error_message = "Private compute, encrypted boot, metadata protection or ingress changed."
  }

  assert {
    condition = (
      aws_vpc_endpoint.s3.vpc_endpoint_type == "Gateway" &&
      aws_vpc_endpoint.s3.service_name == "com.amazonaws.us-east-1.s3" &&
      length(jsondecode(aws_vpc_endpoint.s3.policy).Statement) == 6 &&
      alltrue([for s in jsondecode(aws_vpc_endpoint.s3.policy).Statement :
        s.Resource == "arn:aws:s3:::agenda-fixture-backup/postgres/*" &&
        contains(["s3:GetObject", "s3:PutObject"], s.Action) &&
        s.Condition.ArnEquals["aws:PrincipalArn"] == (s.Action == "s3:GetObject" ? "arn:aws:iam::000000000000:role/fixture-recovery" : "arn:aws:iam::000000000000:role/fixture-archive")
        if s.Action != "s3:GetObjectVersion"
      ]) &&
      length(distinct(values(local.buckets))) == 3 &&
      alltrue([for block in aws_s3_bucket_public_access_block.private :
        block.block_public_acls && block.block_public_policy && block.ignore_public_acls && block.restrict_public_buckets
      ]) &&
      length(aws_s3_bucket_server_side_encryption_configuration.private) == 3 &&
      aws_s3_bucket_versioning.backup.versioning_configuration[0].status == "Enabled"
    )
    error_message = "Check endpoint scope, separation, versioning and public access blocks."
  }

  assert {
    condition = (
      aws_s3_bucket_versioning.artifacts.versioning_configuration[0].status == "Enabled" &&
      aws_instance.api.iam_instance_profile == aws_iam_instance_profile.artifact_reader.name &&
      jsondecode(aws_iam_role.artifact_reader.assume_role_policy).Statement[0].Principal.Service == "ec2.amazonaws.com" &&
      alltrue([for s in jsondecode(aws_iam_role_policy.artifact_reader.policy).Statement : s.Effect == "Allow"]) &&
      toset([for s in jsondecode(aws_iam_role_policy.artifact_reader.policy).Statement :
        "${s.Action}|${s.Resource}|${s.Condition.StringEquals["s3:VersionId"]}|${s.Condition.StringEquals["aws:SourceVpce"]}"
        ]) == toset([for name, version in var.staging_package.object_versions :
        "s3:GetObjectVersion|arn:aws:s3:::agenda-fixture-artifacts/packages/${var.staging_package.manifest_sha256}/${name}|${version}|vpce-00000000000000000"
      ]) &&
      toset([for s in jsondecode(aws_vpc_endpoint.s3.policy).Statement :
        "${s.Resource}|${s.Condition.StringEquals["s3:VersionId"]}|${s.Condition.ArnEquals["aws:PrincipalArn"]}"
        if s.Action == "s3:GetObjectVersion"
        ]) == toset([for name, version in var.staging_package.object_versions :
        "arn:aws:s3:::agenda-fixture-artifacts/packages/${var.staging_package.manifest_sha256}/${name}|${version}|arn:aws:iam::000000000000:role/agenda-fixture-artifact-reader"
      ])
    )
    error_message = "EC2 must only read the four pinned package versions through the private endpoint."
  }

  assert {
    condition = (
      !aws_cloudfront_distribution.edge.enabled &&
      aws_cloudfront_vpc_origin.api.vpc_origin_endpoint_config[0].origin_protocol_policy == "https-only" &&
      aws_cloudfront_origin_access_control.web.signing_behavior == "always" &&
      aws_cloudfront_distribution.edge.default_cache_behavior[0].target_origin_id == "web" &&
      aws_cloudfront_distribution.edge.default_cache_behavior[0].forwarded_values[0].cookies[0].forward == "none" &&
      !aws_cloudfront_distribution.edge.default_cache_behavior[0].forwarded_values[0].query_string &&
      aws_cloudfront_distribution.edge.ordered_cache_behavior[0].target_origin_id == "api" &&
      aws_cloudfront_distribution.edge.ordered_cache_behavior[0].path_pattern == "/api*" &&
      aws_cloudfront_distribution.edge.ordered_cache_behavior[0].viewer_protocol_policy == "https-only" &&
      aws_cloudfront_distribution.edge.ordered_cache_behavior[0].cache_policy_id == "4135ea2d-6df8-44a3-9df3-4b5a84be39ad" &&
      aws_cloudfront_distribution.edge.ordered_cache_behavior[0].origin_request_policy_id == "b689b0a8-53d0-40ab-baf2-68738e2966ac" &&
      length(aws_cloudfront_distribution.edge.custom_error_response) == 11 &&
      alltrue([for err in aws_cloudfront_distribution.edge.custom_error_response : err.error_caching_min_ttl == 0 && err.response_page_path == null])
    )
    error_message = "Verify OAC, TLS, disabled API caching and no error rewrite."
  }

  assert {
    condition = (
      aws_cloudformation_stack.data.parameters.ActiveZone == "use1-az1" &&
      aws_cloudformation_stack.data.parameters.StandbyZone == "use1-az2" &&
      jsondecode(aws_cloudformation_stack.data.template_body).Resources.Postgres.DeletionPolicy == "Retain" &&
      jsondecode(aws_cloudformation_stack.data.template_body).Resources.Postgres.UpdateReplacePolicy == "Retain" &&
      jsondecode(aws_cloudformation_stack.data.template_body).Resources.Postgres.Properties == {
        AvailabilityZoneId = { Ref = "ActiveZone" }
        VolumeType         = "gp3", Size = 10, Encrypted = true
        MultiAvailabilityZoneConfiguration = {
          ConfigurationType        = "multi-az-1"
          StandbyAvailabilityZones = [{ AvailabilityZoneId = { Ref = "StandbyZone" } }]
        }
      }
    )
    error_message = "Expect one encrypted gp3 Multi-AZ volume retained on removal or replacement."
  }
}

run "reject_same_zone" {
  command = plan
  variables { zone_ids = ["use1-az1", "use1-az1"] }
  expect_failures = [var.zone_ids]
}

run "reject_foreign_region" {
  command = plan
  variables { zone_ids = ["use1-az1", "usw2-az1"] }
  expect_failures = [var.zone_ids]
}

run "package_requires_explicit_versions" {
  command = plan
  variables {
    staging_package = {
      manifest_sha256 = "0000000000000000000000000000000000000000000000000000000000000000"
      object_versions = {
        "manifest.json" = "null"
        "backend.tar"   = "fixture-backend"
        "postgres.tar"  = "fixture-postgres"
        "proxy.tar"     = "fixture-proxy"
      }
    }
  }
  expect_failures = [var.staging_package]
}
