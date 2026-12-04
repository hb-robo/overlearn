# State lives in HCP Terraform (free tier), workspace set to Local execution,
# so plan/apply run here or in CI and the Cloudflare token never leaves.
terraform {
  cloud {
    organization = "TODO-hcp-org"
    workspaces {
      name = "overlearn-staging"
    }
  }
}

variable "cloudflare_account_id" {
  type = string
}

# Auth: export CLOUDFLARE_API_TOKEN (scoped Terraform token).
provider "cloudflare" {}

module "platform" {
  source     = "../../modules/platform"
  account_id = var.cloudflare_account_id
  env        = "staging"
}

output "d1_database_id" {
  value = module.platform.d1_database_id
}
