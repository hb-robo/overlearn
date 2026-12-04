# One environment's long-lived Cloudflare resources. Workers code, bindings,
# migrations and secrets stay with Wrangler (see wrangler.toml).

terraform {
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }
}

variable "account_id" {
  type        = string
  description = "Cloudflare account id."
}

variable "env" {
  type        = string
  description = "Environment name, e.g. staging or prod."
}

resource "cloudflare_d1_database" "db" {
  account_id = var.account_id
  name       = "overlearn-${var.env}"
}

# Exports and later team-comms uploads. Lifecycle rules go here when uploads ship.
resource "cloudflare_r2_bucket" "files" {
  account_id = var.account_id
  name       = "overlearn-${var.env}-files"
}

# Later: DNS records / custom domain, Email Service sending domain, queues.

output "d1_database_id" {
  value       = cloudflare_d1_database.db.id
  description = "Paste into wrangler.toml [env.<env>] d1_databases.database_id."
}

output "r2_bucket_name" {
  value = cloudflare_r2_bucket.files.name
}
