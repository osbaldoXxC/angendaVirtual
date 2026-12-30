Pod::Spec.new do |s|
  s.name = 'AgendaMonotonicCandidate'
  s.version = '0.0.0'
  s.summary = 'Isolated monotonic clock candidate'
  s.description = 'Process-scoped elapsed time candidate; no offline access is enabled.'
  s.license = { :type => 'UNLICENSED' }
  s.author = 'Agenda Virtual'
  s.homepage = 'https://example.invalid/'
  s.platforms = { :ios => '15.1' }
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,mm,swift}'
  s.resource_bundles = { 'AgendaMonotonicPrivacy' => ['PrivacyInfo.xcprivacy'] }
end
