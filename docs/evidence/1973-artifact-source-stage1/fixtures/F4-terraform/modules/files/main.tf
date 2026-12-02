variable "count_n" {
  type = number
}

variable "output_dir" {
  type = string
}

resource "local_file" "config" {
  count    = var.count_n
  filename = "${var.output_dir}/config-${count.index}.txt"
  content  = "n=${count.index}"
}

output "paths" {
  value = local_file.config[*].filename
}
