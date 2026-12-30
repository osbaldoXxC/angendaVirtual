# Offline T-029 fixture. Mock tests replace this provider. Never target a real account.
terraform {
  required_version = ">= 1.17.3, < 2.0.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "= 6.75.0"
    }
  }
}

provider "aws" {
  region                  = "us-east-1"
  allowed_account_ids     = ["000000000000"]
  skip_metadata_api_check = true
}
