#!/usr/bin/env ruby
# 生成 platforms/ios/MoyunLauncher.xcodeproj（需要 Ruby gem: xcodeproj）
require 'fileutils'
require 'xcodeproj'

ROOT = File.expand_path('..', __dir__)
IOS_DIR = File.join(ROOT, 'platforms', 'ios')
PROJ_PATH = File.join(IOS_DIR, 'MoyunLauncher.xcodeproj')
APP_DIR = 'MoyunLauncher'

FileUtils.rm_rf(PROJ_PATH)
project = Xcodeproj::Project.new(PROJ_PATH)
project.root_object.attributes['LastSwiftUpdateCheck'] = '1500'
project.root_object.attributes['LastUpgradeCheck'] = '1500'

target = project.new_target(:application, 'MoyunLauncher', :ios, '14.0')
group = project.main_group.new_group(APP_DIR, APP_DIR)

app_delegate = group.new_reference('AppDelegate.swift')
view_controller = group.new_reference('ViewController.swift')
info_plist = group.new_reference('Info.plist')
assets = group.new_reference('Assets.xcassets')
web_assets = group.new_reference('WebAssets')
web_assets.last_known_file_type = 'folder'

target.add_file_references([app_delegate, view_controller])
target.add_resources([assets, web_assets])

# 让 Info.plist 在 Xcode 中可见但不作为资源拷贝
info_plist.include_in_index = '0' if info_plist.respond_to?(:include_in_index=)

target.build_configurations.each do |config|
  bs = config.build_settings
  release = config.name == 'Release'
  bs['PRODUCT_BUNDLE_IDENTIFIER'] = 'com.inkverse.moyun'
  bs['PRODUCT_NAME'] = 'MoyunLauncher'
  bs['INFOPLIST_FILE'] = "#{APP_DIR}/Info.plist"
  bs['GENERATE_INFOPLIST_FILE'] = 'NO'
  bs['MARKETING_VERSION'] = File.read(File.join(ROOT, 'package.json'))[/"version"\s*:\s*"([^"]+)"/, 1]
  bs['CURRENT_PROJECT_VERSION'] = '32'
  bs['SWIFT_VERSION'] = '5.0'
  bs['IPHONEOS_DEPLOYMENT_TARGET'] = '14.0'
  bs['TARGETED_DEVICE_FAMILY'] = '1,2'
  bs['SDKROOT'] = 'iphoneos'
  bs['SUPPORTED_PLATFORMS'] = 'iphoneos iphonesimulator'
  bs['ASSETCATALOG_COMPILER_APPICON_NAME'] = 'AppIcon'
  bs['ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME'] = 'AccentColor'
  bs['CODE_SIGN_STYLE'] = 'Automatic'
  bs['DEVELOPMENT_TEAM'] = ''
  bs['CLANG_ENABLE_MODULES'] = 'YES'
  bs['SWIFT_OPTIMIZATION_LEVEL'] = release ? '-O' : '-Onone'
  bs['SWIFT_COMPILATION_MODE'] = release ? 'wholemodule' : 'singlefile'
  bs['SWIFT_ACTIVE_COMPILATION_CONDITIONS'] = release ? '' : 'DEBUG'
  bs['ENABLE_USER_SCRIPT_SANDBOXING'] = 'NO'
  bs['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks']
  bs['ONLY_ACTIVE_ARCH'] = release ? 'NO' : 'YES'
  bs['VERSIONING_SYSTEM'] = 'apple-generic'
end

project.build_configurations.each do |config|
  bs = config.build_settings
  bs['IPHONEOS_DEPLOYMENT_TARGET'] = '14.0'
  bs['SDKROOT'] = 'iphoneos'
  bs['SWIFT_VERSION'] = '5.0'
  bs['CLANG_ENABLE_MODULES'] = 'YES'
  bs['ENABLE_USER_SCRIPT_SANDBOXING'] = 'NO'
end

project.root_object.attributes['TargetAttributes'] = {
  target.uuid => { 'CreatedOnToolsVersion' => '15.0' }
}

scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(target)
scheme.set_launch_target(target)
scheme.save_as(project.path, 'MoyunLauncher', true)

project.save
puts "已生成 #{PROJ_PATH}"
