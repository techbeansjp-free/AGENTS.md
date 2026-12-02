# #1973 段1の合成fixture。cloudに接続しないprovider（local・null）と組込みのterraform_dataだけを使う。applyしない。
terraform {
  required_version = ">= 1.6.0"
  required_providers {
    local = {
      source  = "hashicorp/local"
      version = "2.9.1"
    }
    null = {
      source  = "hashicorp/null"
      version = "3.3.2"
    }
  }
}

variable "environments" {
  type    = set(string)
  default = ["dev", "stg"]
}

variable "config_count" {
  type    = number
  default = 2
}

variable "service_token" {
  type      = string
  sensitive = true
}

module "files" {
  source     = "./modules/files"
  count_n    = var.config_count
  output_dir = "${path.module}/out"
}

resource "terraform_data" "version" {
  input = "1.0.0"
}

resource "null_resource" "bootstrap" {
  triggers = {
    version = terraform_data.version.output
  }
}

# N1: data sourceは管理するresourceではない
data "local_file" "template" {
  filename = "${path.module}/template.txt"
}

resource "local_file" "readme" {
  filename = "${path.module}/out/README.txt"
  content  = data.local_file.template.content
}

resource "local_sensitive_file" "secret_conf" {
  filename = "${path.module}/out/secret.conf"
  content  = "token=${var.service_token}"
}

resource "null_resource" "per_env" {
  for_each = var.environments
  triggers = {
    env = each.key
  }
}

resource "null_resource" "after_files" {
  depends_on = [module.files]
}

resource "local_file" "manifest" {
  filename = "${path.module}/out/manifest.txt"
  content  = join("\n", concat(module.files.paths, [null_resource.bootstrap.id]))
}

output "manifest_path" {
  value = local_file.manifest.filename
}
