Feature: The Uptime Kuma plugin on the dashboard
  Once the plugin is activated and installed, the sites folders offer the Uptime Kuma builder, each AI folder lists
  the items of its kind the plugin ships, and the Plugins page lists the plugin with what it ships.

  # Settings lists every plugin that was added; the package and what the plugin ships are on its own page.
  Scenario: Settings lists the plugin, and its own page names its package and what it ships
    Given I am on "/settings"
     Then I should see "Uptime Kuma"
     When I go to "/settings/plugin/uptime-kuma"
     Then I should see "@webship.co/workspace-uptime-kuma"
      And I should see "cmd-uptime-kuma-project.sh"
      And I should see "uptime-kuma-app-builder"

  Scenario: A sites folder offers the Uptime Kuma builder
    Given I am on "/dev"
     Then "option[value='cmd-uptime-kuma-project.sh']" should be attached

  # The AI folders are searched by name: with every plugin on, a folder lists more than one page of items.
  Scenario: The AI Agents folder lists the agents the plugin ships
    Given I am on "/ai-agents?q=uptime-kuma-"
     Then I should see "uptime-kuma-app-builder"
      And I should see "uptime-kuma-tester"

  Scenario: The AI Skills folder lists the skill the plugin ships
    Given I am on "/ai-skills?q=uptime-kuma-scenarios"
     Then I should see "uptime-kuma-scenarios"

  Scenario: The AI Commands folder lists the command the plugin ships
    Given I am on "/ai-commands?q=uptime-kuma-test"
     Then I should see "uptime-kuma-test"

  Scenario: The AI Prompts folder lists the prompts the plugin ships
    Given I am on "/ai-prompts?q=uptime-kuma-"
     Then I should see "uptime-kuma-build-and-test"
      And I should see "uptime-kuma-scenarios-for-an-app"
