Feature: A nightly job reports to its push monitor
  A push monitor of the scenario's own: up at a push, down at a failed push with its toast, paused and resumed, and
  deleted before the scenario ends.

  Background:
    Given I am signed in to the monitoring dashboard as "admin"

  # Uptime Kuma 2.5 raises "this.$t is not a function" in the browser after it saves a monitor, an error of its own:
  # reported, not failed on.
  @js-warn
  Scenario: Up at a push, down at a failed one, paused, resumed, deleted
    When I add a push monitor named "Webship test nightly job"
    Then I should see the toast "Added Successfully."
    When the "Webship test nightly job" monitor gets a push up
    Then the "Webship test nightly job" monitor should be up
    When the "Webship test nightly job" monitor gets a push down with the message "Disk full"
    Then the "Webship test nightly job" monitor should be down
    And I should see the toast "[Webship test nightly job] [DOWN] Disk full"
    When I close the toast "[Webship test nightly job] [DOWN] Disk full"
    And I pause the "Webship test nightly job" monitor
    Then the "Webship test nightly job" monitor should be paused
    When I resume the "Webship test nightly job" monitor
    Then the "Webship test nightly job" monitor should not be paused
    When I delete the "Webship test nightly job" monitor
    Then the monitor list should not show "Webship test nightly job"
