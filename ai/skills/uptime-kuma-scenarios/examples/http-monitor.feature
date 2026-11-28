Feature: An HTTP monitor of the app itself
  An HTTP monitor on the app's own address in its container, up at its first check, found by the search and the
  filters, counted on the dashboard, and deleted before the scenario ends.

  Background:
    Given I am signed in to the monitoring dashboard as "admin"

  # Uptime Kuma 2.5 raises "this.$t is not a function" in the browser after it saves a monitor, an error of its own:
  # reported, not failed on.
  @js-warn
  Scenario: Up at its first check, then found, counted and deleted
    When I add an HTTP monitor named "Webship test home page" for "http://localhost:3001"
    Then the "Webship test home page" monitor should be up
    And the "Webship test home page" monitor should have at least 1 heartbeat
    When I search the monitors for "Webship test"
    Then the monitor list should show "Webship test home page"
    When I filter the monitors by "Up"
    Then the monitor list should show "Webship test home page"
    When I filter the monitors by "Up"
    And I search the monitors for ""
    Then the important events should show "Webship test home page"
    When I delete the "Webship test home page" monitor
    Then the monitor list should not show "Webship test home page"
