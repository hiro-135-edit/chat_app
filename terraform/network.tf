locals {
  subnets = {
    public_a = { cidr = "10.0.2.0/24", az = "ap-northeast-1a", name = "public-subnet-a" }
    public_c = { cidr = "10.0.3.0/24", az = "ap-northeast-1c", name = "public-subnet-c" }
    app_a    = { cidr = "10.0.10.0/24", az = "ap-northeast-1a", name = "app-subnet-a" }
    db_a     = { cidr = "10.0.20.0/24", az = "ap-northeast-1a", name = "db-subnet-a" }
    db_c     = { cidr = "10.0.30.0/24", az = "ap-northeast-1c", name = "db-subnet-c" }
  }
}

resource "aws_subnet" "main" {
  for_each                = local.subnets
  vpc_id                  = aws_vpc.main.id
  cidr_block              = each.value.cidr
  availability_zone       = each.value.az
  map_public_ip_on_launch = false
  tags                    = { Name = each.value.name }
  lifecycle { prevent_destroy = true }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = "chatapp-gateway" }
  lifecycle { prevent_destroy = true }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }
  tags = { Name = "rtb-public" }
  lifecycle { prevent_destroy = true }
}

resource "aws_route_table" "app" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = "rtb-private-app-a" }
  # NAT route belongs to runtime; S3 gateway route belongs to AWS. Never reconcile
  # this inline route set from persistent state, even during a daytime apply.
  lifecycle {
    prevent_destroy = true
    ignore_changes  = [route]
  }
}

resource "aws_route_table" "db" {
  vpc_id = aws_vpc.main.id
  route  = []
  tags   = { Name = "rtb-private-db" }
  lifecycle { prevent_destroy = true }
}

resource "aws_route_table_association" "main" {
  for_each = {
    public_a = aws_route_table.public.id
    public_c = aws_route_table.public.id
    app_a    = aws_route_table.app.id
    db_a     = aws_route_table.db.id
    db_c     = aws_route_table.db.id
  }
  subnet_id      = aws_subnet.main[each.key].id
  route_table_id = each.value
}

resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.main.id
  service_name      = "com.amazonaws.ap-northeast-1.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.app.id]
  tags              = { Name = "chatapp-s3" }
  lifecycle { prevent_destroy = true }
}
