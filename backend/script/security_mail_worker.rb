# DBに保存済みの送信依頼だけを処理します。プロセス再起動でもpending依頼は残ります。
stop = false
%w[TERM INT].each { |signal| Signal.trap(signal) { stop = true } }
last_cleanup = Time.at(0)
until stop
  begin
    SecurityMailDelivery.where(status: 'pending').order(:id).limit(20).pluck(:id).each do |id|
      break if stop

      DeliverSecurityMailJob.perform_now(id)
    end
    if last_cleanup < 5.minutes.ago
      SecurityMailMaintenance.run
      last_cleanup = Time.current
    end
  rescue StandardError => e
    Rails.logger.error("security_mail_worker_failed error_class=#{e.class.name}")
  ensure
    ActiveRecord::Base.connection_handler.clear_active_connections!
  end
  sleep 1 unless stop
end
