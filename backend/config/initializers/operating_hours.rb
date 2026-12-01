# frozen_string_literal: true

require Rails.root.join('lib/operating_hours')
Rails.application.config.middleware.insert_before 0, OperatingHours
