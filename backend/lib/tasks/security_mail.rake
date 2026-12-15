namespace :security_mail do
  desc 'Remove expired temporary registrations, stale rate limits, and old mail audit records'
  task cleanup: :environment do
    SecurityMailMaintenance.run
  end
end
