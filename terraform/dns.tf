resource "aws_route53_zone" "main" {
  name          = "chatroomblog.com"
  comment       = "HostedZone created by Route53 Registrar"
  force_destroy = false
  lifecycle { prevent_destroy = true }
}

resource "aws_acm_certificate" "api" {
  domain_name       = "api.chatroomblog.com"
  validation_method = "DNS"
  lifecycle { prevent_destroy = true }
}

resource "aws_route53_record" "validation" {
  zone_id = aws_route53_zone.main.zone_id
  name    = "_dec38319b611556333d58f821ddaf801.api.chatroomblog.com"
  type    = "CNAME"
  ttl     = 300
  records = ["_ffdf6dad8c1e7d1b293fa6a1d2497cf4.jkddzztszm.acm-validations.aws."]
  lifecycle { prevent_destroy = true }
}

resource "aws_route53_record" "frontend" {
  zone_id = aws_route53_zone.main.zone_id
  name    = "chatroomblog.com"
  type    = "A"
  ttl     = 300
  records = ["216.198.79.1"]
  lifecycle { prevent_destroy = true }
}

resource "aws_route53_record" "www" {
  zone_id = aws_route53_zone.main.zone_id
  name    = "www.chatroomblog.com"
  type    = "CNAME"
  ttl     = 300
  records = ["71d629319d472313.vercel-dns-017.com."]
  lifecycle { prevent_destroy = true }
}
