resource "aws_db_subnet_group" "main" {
  name        = "chatapp-db-subnet-group"
  description = "chatapp-db-subnet-group"
  subnet_ids  = [aws_subnet.main["db_a"].id, aws_subnet.main["db_c"].id]
  lifecycle { prevent_destroy = true }
}

resource "aws_db_instance" "main" {
  identifier                   = "chat-app-db"
  snapshot_identifier          = var.restore_snapshot_identifier
  engine                       = "postgres"
  engine_version               = var.postgres_engine_version
  instance_class               = "db.t4g.micro"
  allocated_storage            = 20
  storage_type                 = "gp3"
  storage_encrypted            = true
  multi_az                     = false
  availability_zone            = aws_subnet.main["db_a"].availability_zone
  publicly_accessible          = false
  db_subnet_group_name         = aws_db_subnet_group.main.name
  vpc_security_group_ids       = [aws_security_group.main["rds"].id]
  backup_retention_period      = 7
  backup_window                = "01:00-01:30"
  maintenance_window           = "sat:02:00-sat:03:00"
  auto_minor_version_upgrade   = true
  allow_major_version_upgrade  = false
  deletion_protection          = true
  skip_final_snapshot          = false
  final_snapshot_identifier    = "chat-app-db-final-manual-retirement"
  delete_automated_backups     = false
  copy_tags_to_snapshot        = true
  performance_insights_enabled = false
  monitoring_interval          = 0
  lifecycle {
    prevent_destroy = true
    # A restore source is an initial creation input, never a daily control.
    ignore_changes = [snapshot_identifier]
  }
}
