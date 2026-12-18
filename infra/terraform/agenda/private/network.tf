# Synthetic IDs and a non-existent account. Only terraform test with mock_provider.
variable "zone_ids" {
  type     = list(string)
  default  = ["use1-az1", "use1-az2"]
  nullable = false
  validation {
    condition = (length(var.zone_ids) == 2 && length(distinct(var.zone_ids)) == 2 &&
    alltrue([for id in var.zone_ids : can(regex("^use1-az[0-9]+$", id))]))
    error_message = "Choose two distinct us-east-1 zone IDs."
  }
}

resource "aws_vpc" "agenda" {
  cidr_block           = "10.92.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true
}

# Required by CloudFront VPC origins. No route from the private subnets to the IGW.
resource "aws_internet_gateway" "origin" {
  vpc_id = aws_vpc.agenda.id
}

resource "aws_subnet" "private" {
  count                   = 2
  vpc_id                  = aws_vpc.agenda.id
  availability_zone_id    = var.zone_ids[count.index]
  cidr_block              = cidrsubnet(aws_vpc.agenda.cidr_block, 8, count.index)
  map_public_ip_on_launch = false
}

resource "aws_route_table" "private" {
  vpc_id = aws_vpc.agenda.id
}

resource "aws_route_table_association" "private" {
  count          = 2
  subnet_id      = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.private.id
}

resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.agenda.id
  service_name      = "com.amazonaws.us-east-1.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.private.id]
  # Pinned image reads and backups have separate principals and paths.
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([for role, action in { archive = "s3:PutObject", recovery = "s3:GetObject" } : {
      Effect    = "Allow", Principal = "*", Action = action
      Resource  = "arn:aws:s3:::${local.buckets.backup}/postgres/*"
      Condition = { ArnEquals = { "aws:PrincipalArn" = "arn:aws:iam::000000000000:role/fixture-${role}" } }
      }], [
      for statement in local.package_reads : merge(statement, {
        Principal = "*"
        Condition = merge(statement.Condition, {
          ArnEquals = { "aws:PrincipalArn" = aws_iam_role.artifact_reader.arn }
        })
      })
    ])
  })
}

resource "aws_security_group" "api" {
  vpc_id = aws_vpc.agenda.id
  # Synthetic CloudFront origin-facing prefix list, not a public CIDR.
  ingress {
    from_port       = 443
    to_port         = 443
    protocol        = "tcp"
    prefix_list_ids = ["pl-00000000000000000"]
  }
  egress {
    from_port       = 443
    to_port         = 443
    protocol        = "tcp"
    prefix_list_ids = [aws_vpc_endpoint.s3.prefix_list_id]
  }
}

resource "aws_instance" "api" {
  ami                         = "ami-00000000000000000"
  instance_type               = "t4g.small"
  subnet_id                   = aws_subnet.private[0].id
  associate_public_ip_address = false
  vpc_security_group_ids      = [aws_security_group.api.id]
  iam_instance_profile        = aws_iam_instance_profile.artifact_reader.name
  depends_on                  = [aws_iam_role_policy.artifact_reader]
  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }
  root_block_device {
    volume_type = "gp3"
    volume_size = 10
    encrypted   = true
  }
}

resource "aws_cloudformation_stack" "data" {
  name          = "agenda-fixture-data"
  template_body = file("${path.module}/data-volume.json")
  parameters = {
    ActiveZone  = aws_subnet.private[0].availability_zone_id
    StandbyZone = aws_subnet.private[1].availability_zone_id
  }
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_volume_attachment" "postgres" {
  device_name = "/dev/sdf"
  volume_id   = aws_cloudformation_stack.data.outputs["VolumeId"]
  instance_id = aws_instance.api.id
  lifecycle {
    prevent_destroy = true
  }
}
