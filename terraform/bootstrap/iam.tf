resource "aws_iam_openid_connect_provider" "github" {
  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = ["2b18947a6a9fc7764fd8b5fb18a863b0c6dac24f"]
  lifecycle { prevent_destroy = true }
}
import {
  to = aws_iam_openid_connect_provider.github
  id = "arn:aws:iam::204681964164:oidc-provider/token.actions.githubusercontent.com"
}

locals {
  roles = {
    plan    = "repo:${var.github_repository}:ref:refs/heads/main"
    runtime = "repo:${var.github_repository}:ref:refs/heads/main"
    deploy  = "repo:${var.github_repository}:ref:refs/heads/main"
    apply   = "repo:${var.github_repository}:environment:infra-production"
  }
  read_actions = [
    "ec2:DescribeVpcs", "ec2:DescribeVpcAttribute", "ec2:DescribeSubnets", "ec2:DescribeInternetGateways",
    "ec2:DescribeRouteTables", "ec2:DescribeSecurityGroups", "ec2:DescribeSecurityGroupRules", "ec2:DescribeVpcEndpoints",
    "ec2:DescribeNatGateways", "ec2:DescribeAddresses", "ec2:DescribeTags", "ec2:DescribeNetworkInterfaces",
    "elasticloadbalancing:DescribeLoadBalancers", "elasticloadbalancing:DescribeLoadBalancerAttributes",
    "elasticloadbalancing:DescribeListeners", "elasticloadbalancing:DescribeListenerAttributes",
    "elasticloadbalancing:DescribeTargetGroups", "elasticloadbalancing:DescribeTargetGroupAttributes",
    "elasticloadbalancing:DescribeTargetHealth", "elasticloadbalancing:DescribeTags",
    "ecs:DescribeClusters", "ecs:DescribeServices", "ecs:DescribeCapacityProviders", "ecs:ListTagsForResource", "ecs:ListTasks", "ecs:DescribeTasks",
    "rds:DescribeDBInstances", "rds:DescribeDBSnapshots", "rds:DescribeDBSubnetGroups", "rds:DescribeDBEngineVersions", "rds:ListTagsForResource",
    "ecr:DescribeRepositories", "ecr:DescribeImages", "ecr:ListTagsForResource",
    "acm:DescribeCertificate", "acm:ListTagsForCertificate",
    "route53:GetHostedZone", "route53:GetChange", "route53:ListResourceRecordSets", "route53:ListTagsForResource",
    "logs:DescribeLogGroups", "logs:ListTagsForResource", "logs:ListTagsLogGroup",
    "iam:GetRole", "iam:GetRolePolicy", "iam:ListRolePolicies", "iam:ListRoleTags", "iam:ListAttachedRolePolicies", "iam:GetPolicy", "iam:GetPolicyVersion",
    "cloudformation:DescribeStacks", "cloudformation:ListStackResources"
  ]
  state_scopes = { plan = ["persistent"], apply = ["persistent"], runtime = ["runtime"] }
  service_arn  = "arn:aws:ecs:ap-northeast-1:${var.aws_account_id}:service/chatapp-ecs/nginx-task-service-vsvl6nbk"
  runtime_statements = [
    { Effect = "Allow", Action = ["ecs:UpdateService"], Resource = local.service_arn },
    { Effect = "Allow", Action = ["rds:StartDBInstance", "rds:StopDBInstance"], Resource = "arn:aws:rds:ap-northeast-1:${var.aws_account_id}:db:chat-app-db" },
    { Effect = "Allow", Action = ["elasticloadbalancing:CreateLoadBalancer", "elasticloadbalancing:CreateListener", "elasticloadbalancing:AddTags", "elasticloadbalancing:RemoveTags", "elasticloadbalancing:ModifyLoadBalancerAttributes", "elasticloadbalancing:SetSecurityGroups", "elasticloadbalancing:SetSubnets", "elasticloadbalancing:SetIpAddressType", "elasticloadbalancing:ModifyListener", "elasticloadbalancing:DeleteListener", "elasticloadbalancing:DeleteLoadBalancer"], Resource = ["arn:aws:elasticloadbalancing:ap-northeast-1:${var.aws_account_id}:loadbalancer/app/ecs-alb/*", "arn:aws:elasticloadbalancing:ap-northeast-1:${var.aws_account_id}:listener/app/ecs-alb/*/*"] },
    { Effect = "Allow", Action = ["ec2:AllocateAddress"], Resource = "arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:elastic-ip/*", Condition = { StringEquals = { "aws:RequestTag/Lifecycle" = "runtime", "aws:RequestTag/Project" = "chatapp" } } },
    { Effect = "Allow", Action = ["ec2:CreateNatGateway"], Resource = "arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:natgateway/*", Condition = { StringEquals = { "aws:RequestTag/Lifecycle" = "runtime", "aws:RequestTag/Project" = "chatapp" } } },
    { Effect = "Allow", Action = ["ec2:CreateNatGateway"], Resource = "arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:elastic-ip/*", Condition = { StringEquals = { "aws:ResourceTag/Lifecycle" = "runtime", "aws:ResourceTag/Project" = "chatapp" } } },
    { Effect = "Allow", Action = ["ec2:CreateNatGateway"], Resource = ["arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:subnet/subnet-00d9fd2a1efb02674", "arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:vpc/vpc-0f6301c1d3dfefc55"] },
    { Effect = "Allow", Action = ["ec2:DeleteNatGateway", "ec2:ReleaseAddress"], Resource = ["arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:natgateway/*", "arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:elastic-ip/*"], Condition = { StringEquals = { "aws:ResourceTag/Lifecycle" = "runtime", "aws:ResourceTag/Project" = "chatapp" } } },
    { Effect = "Allow", Action = ["ec2:CreateTags"], Resource = ["arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:natgateway/*", "arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:elastic-ip/*"], Condition = { StringEquals = { "ec2:CreateAction" = ["AllocateAddress", "CreateNatGateway"] } } },
    { Effect = "Allow", Action = ["ec2:CreateTags", "ec2:DeleteTags"], Resource = ["arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:natgateway/*", "arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:elastic-ip/*"], Condition = { StringEquals = { "aws:ResourceTag/Lifecycle" = "runtime", "aws:ResourceTag/Project" = "chatapp" } } },
    { Effect = "Allow", Action = ["ec2:CreateRoute", "ec2:ReplaceRoute", "ec2:DeleteRoute"], Resource = "arn:aws:ec2:ap-northeast-1:${var.aws_account_id}:route-table/rtb-01354b14debc79eeb" },
    { Effect = "Allow", Action = ["route53:ChangeResourceRecordSets"], Resource = "arn:aws:route53:::hostedzone/Z059166927ZV2X5ZX6GYQ", Condition = { "ForAllValues:StringEquals" = { "route53:ChangeResourceRecordSetsNormalizedRecordNames" = ["api.chatroomblog.com"], "route53:ChangeResourceRecordSetsRecordTypes" = ["A"] } } }
  ]
}

resource "aws_iam_role" "github" {
  for_each             = local.roles
  name                 = "chatapp-${each.key}"
  max_session_duration = 7200
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow", Principal = { Federated = aws_iam_openid_connect_provider.github.arn }, Action = "sts:AssumeRoleWithWebIdentity"
      Condition = { StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com", "token.actions.githubusercontent.com:sub" = each.value } }
    }]
  })
  lifecycle { prevent_destroy = true }
}

resource "aws_iam_role_policy" "read" {
  for_each = local.roles
  name     = "read-project-metadata"
  role     = aws_iam_role.github[each.key].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    # Persistent の refresh にだけ必要な、秘密値を含まないメタデータ参照。
    { Effect = "Allow", Action = concat(local.read_actions, contains(["plan", "apply"], each.key) ? ["ec2:DescribePrefixLists", "ssm:DescribeParameters"] : [], each.key == "runtime" ? ["ec2:DescribeAddressesAttribute"] : []), Resource = "*" },
    { Effect = "Allow", Action = ["ssm:GetParameter", "ssm:ListTagsForResource"], Resource = "arn:aws:ssm:ap-northeast-1:${var.aws_account_id}:parameter/chatapp/infra/*" }
  ] })
}

resource "aws_iam_role_policy" "state" {
  for_each = local.state_scopes
  name     = "terraform-state"
  role     = aws_iam_role.github[each.key].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["s3:ListBucket"], Resource = local.state_bucket_arn },
    { Effect = "Allow", Action = each.key == "plan" ? ["s3:GetObject"] : ["s3:GetObject", "s3:PutObject"], Resource = [for key in each.value : "${local.state_bucket_arn}/${key}/terraform.tfstate"] },
    { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = [for key in each.value : "${local.state_bucket_arn}/${key}/terraform.tfstate.tflock"] }
  ] })
}

resource "aws_iam_role_policy" "runtime" {
  name = "daily-runtime-only"
  role = aws_iam_role.github["runtime"].id
  policy = jsonencode({ Version = "2012-10-17", Statement = concat(local.runtime_statements, [
    { Effect = "Allow", Action = ["iam:PassRole"], Resource = ["arn:aws:iam::${var.aws_account_id}:role/chatapp-task", "arn:aws:iam::${var.aws_account_id}:role/chatapp-task-execution"], Condition = { StringEquals = { "iam:PassedToService" = "ecs-tasks.amazonaws.com" } } },
    { Effect = "Deny", Action = ["rds:DeleteDBInstance", "rds:DeleteDBSnapshot", "ec2:DeleteVpc", "ec2:DeleteSubnet", "ec2:DeleteSecurityGroup", "ec2:CreateVpcEndpoint", "ec2:DeleteVpcEndpoints", "ecs:DeleteService", "ecr:DeleteRepository", "acm:DeleteCertificate"], Resource = "*" }
  ]) })
}

resource "aws_iam_role_policy" "deploy" {
  name = "publish-release"
  role = aws_iam_role.github["deploy"].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["ecr:GetAuthorizationToken", "ecs:RegisterTaskDefinition"], Resource = "*" },
    { Effect = "Allow", Action = ["ecr:BatchCheckLayerAvailability", "ecr:CompleteLayerUpload", "ecr:UploadLayerPart", "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"], Resource = [for name in ["rails-api", "nginx"] : "arn:aws:ecr:ap-northeast-1:${var.aws_account_id}:repository/${name}"] },
    { Effect = "Allow", Action = ["ecs:UpdateService"], Resource = local.service_arn },
    { Effect = "Allow", Action = ["ssm:PutParameter"], Resource = "arn:aws:ssm:ap-northeast-1:${var.aws_account_id}:parameter/chatapp/infra/release" },
    { Effect = "Allow", Action = ["iam:PassRole"], Resource = ["arn:aws:iam::${var.aws_account_id}:role/chatapp-task", "arn:aws:iam::${var.aws_account_id}:role/chatapp-task-execution"], Condition = { StringEquals = { "iam:PassedToService" = "ecs-tasks.amazonaws.com" } } }
  ] })
}

# Permanent changes use a separately reviewed Environment. Runtime has none of these rights.
resource "aws_iam_role_policy" "apply" {
  name = "approved-persistent-changes"
  role = aws_iam_role.github["apply"].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["ec2:CreateVpc", "ec2:ModifyVpcAttribute", "ec2:CreateSubnet", "ec2:ModifySubnetAttribute", "ec2:CreateInternetGateway", "ec2:CreateRouteTable", "ec2:CreateRoute", "ec2:CreateSecurityGroup", "ec2:ModifySecurityGroupRules", "ec2:CreateVpcEndpoint", "ec2:ModifyVpcEndpoint", "ec2:CreateTags", "ec2:AttachInternetGateway", "ec2:AssociateRouteTable", "ec2:ReplaceRouteTableAssociation", "ec2:AuthorizeSecurityGroupIngress", "ec2:AuthorizeSecurityGroupEgress", "ec2:RevokeSecurityGroupIngress", "ec2:RevokeSecurityGroupEgress", "ec2:DeleteRoute", "ec2:DeleteTags", "rds:RestoreDBInstanceFromDBSnapshot", "rds:ModifyDBInstance", "rds:CreateDBSubnetGroup", "rds:ModifyDBSubnetGroup", "rds:AddTagsToResource", "rds:RemoveTagsFromResource", "ecs:CreateCluster", "ecs:UpdateClusterSettings", "ecs:UpdateCluster", "ecs:PutClusterCapacityProviders", "ecs:CreateService", "ecs:UpdateService", "ecs:TagResource", "ecs:UntagResource", "logs:CreateLogGroup", "logs:PutRetentionPolicy", "logs:TagResource", "logs:UntagResource", "ecr:CreateRepository", "ecr:PutImageTagMutability", "ecr:PutImageScanningConfiguration", "ecr:TagResource", "ecr:UntagResource", "elasticloadbalancing:CreateTargetGroup", "elasticloadbalancing:ModifyTargetGroup", "elasticloadbalancing:ModifyTargetGroupAttributes", "elasticloadbalancing:AddTags", "elasticloadbalancing:RemoveTags", "acm:RequestCertificate", "acm:AddTagsToCertificate", "acm:RemoveTagsFromCertificate"], Resource = "*", Condition = { StringEquals = { "aws:RequestedRegion" = "ap-northeast-1" } } },
    { Effect = "Allow", Action = ["route53:ChangeResourceRecordSets", "route53:UpdateHostedZoneComment"], Resource = "arn:aws:route53:::hostedzone/Z059166927ZV2X5ZX6GYQ" },
    { Effect = "Allow", Action = ["iam:CreateRole", "iam:UpdateAssumeRolePolicy", "iam:PutRolePolicy", "iam:AttachRolePolicy", "iam:TagRole", "iam:UntagRole", "iam:PassRole"], Resource = ["arn:aws:iam::${var.aws_account_id}:role/chatapp-task", "arn:aws:iam::${var.aws_account_id}:role/chatapp-task-execution"] },
    { Effect = "Allow", Action = ["ssm:PutParameter", "ssm:AddTagsToResource", "ssm:RemoveTagsFromResource"], Resource = "arn:aws:ssm:ap-northeast-1:${var.aws_account_id}:parameter/chatapp/infra/runtime-config" },
    { Effect = "Deny", Action = ["rds:DeleteDBInstance", "rds:DeleteDBSnapshot", "ec2:DeleteVpc", "ec2:DeleteSubnet", "ecs:DeleteService", "ecr:DeleteRepository", "acm:DeleteCertificate"], Resource = "*" }
  ] })
}
