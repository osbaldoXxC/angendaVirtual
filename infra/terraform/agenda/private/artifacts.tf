# Offline simulation of the private staging image delivery path.
variable "staging_package" {
  type = object({
    manifest_sha256 = string
    object_versions = map(string)
  })
  default = {
    manifest_sha256 = "0000000000000000000000000000000000000000000000000000000000000000"
    object_versions = {
      "manifest.json" = "fixture-manifest"
      "backend.tar"   = "fixture-backend"
      "postgres.tar"  = "fixture-postgres"
      "proxy.tar"     = "fixture-proxy"
    }
  }
  nullable = false

  validation {
    condition = (
      can(regex("^[a-f0-9]{64}$", var.staging_package.manifest_sha256)) &&
      toset(keys(var.staging_package.object_versions)) == toset(["manifest.json", "backend.tar", "postgres.tar", "proxy.tar"]) &&
      alltrue([for version in values(var.staging_package.object_versions) :
        try(length(version) > 0 && length(version) <= 1024 && version != "null" && trimspace(version) == version, false)
      ])
    )
    error_message = "Provide a manifest SHA-256 and four explicit S3 object version IDs."
  }
}

locals {
  package_prefix = "packages/${var.staging_package.manifest_sha256}"
  package_reads = [
    for file, version in var.staging_package.object_versions : {
      Effect   = "Allow"
      Action   = "s3:GetObjectVersion"
      Resource = "arn:aws:s3:::${local.buckets.artifacts}/${local.package_prefix}/${file}"
      Condition = { StringEquals = {
        "s3:VersionId" = version
      } }
    }
  ]
}

resource "aws_s3_bucket_versioning" "artifacts" {
  bucket = aws_s3_bucket.private["artifacts"].id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_iam_role" "artifact_reader" {
  name = "agenda-fixture-artifact-reader"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "ec2.amazonaws.com" }
    }]
  })
}

resource "aws_iam_instance_profile" "artifact_reader" {
  name = "agenda-fixture-artifact-reader"
  role = aws_iam_role.artifact_reader.name
}

resource "aws_iam_role_policy" "artifact_reader" {
  name = "read-one-package"
  role = aws_iam_role.artifact_reader.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      for statement in local.package_reads : merge(statement, {
        Condition = { StringEquals = merge(statement.Condition.StringEquals, {
          "aws:SourceVpce" = aws_vpc_endpoint.s3.id
        }) }
      })
    ]
  })
}
