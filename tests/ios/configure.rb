# Adds the test-only target to the ignored Expo-generated Xcode project.
require 'fileutils'
require 'xcodeproj'

project_path = 'ios/Nitida.xcodeproj'
project = Xcodeproj::Project.open(project_path)
app = project.targets.find { |candidate| candidate.name == 'Nitida' }
tests = project.targets.find { |candidate| candidate.name == 'NitidaUITests' }
FileUtils.mkdir_p('ios/NitidaUITests')
FileUtils.cp('tests/ios/StatementFlow.swift', 'ios/NitidaUITests/StatementFlow.swift')

unless tests
  tests = project.new_target(:ui_test_bundle, 'NitidaUITests', :ios, '16.4')
  tests.add_dependency(app)
  group = project.main_group.new_group('NitidaUITests', 'NitidaUITests')
  tests.source_build_phase.add_file_reference(group.new_file('StatementFlow.swift'))
  scheme = Xcodeproj::XCScheme.new(File.join(project_path, 'xcshareddata/xcschemes/Nitida.xcscheme'))
  scheme.add_test_target(tests)
  scheme.test_action.build_configuration = 'Release'
  scheme.save!
end

tests.build_configurations.each do |config|
  config.build_settings.merge!(
    'GENERATE_INFOPLIST_FILE' => 'YES',
    'PRODUCT_NAME' => '$(TARGET_NAME)',
    'PRODUCT_BUNDLE_IDENTIFIER' => 'com.nitida.finance.uitests',
    'SWIFT_VERSION' => '5.0',
    'TEST_TARGET_NAME' => 'Nitida'
  )
end
project.save
