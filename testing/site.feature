Feature: The Uptime Kuma app of this project
  Its admin signs in through the login form and out again, a push monitor goes up at its first push and goes when it
  is deleted, and the app answers its entry page. Written by the Uptime Kuma plugin's testing setup as a first feature;
  make it this app's own.

  Scenario: The admin signs in through the form, and out again
    When I sign in to the monitoring dashboard as "admin"
    Then I should be signed in to the monitoring dashboard
    When I sign out of the monitoring dashboard
    Then I should be signed out of the monitoring dashboard

  # Uptime Kuma 2.5 raises "this.$t is not a function" in the browser after it saves a monitor, an error of its own:
  # the scenario reports it and does not fail on it (@js-warn). It deletes what it adds.
  @js-warn
  Scenario: A push monitor is up at its first push, and gone once deleted
    Given I am signed in to the monitoring dashboard as "admin"
    When I add a push monitor named "Webship test push"
    And the "Webship test push" monitor gets a push up with the message "first push"
    Then the "Webship test push" monitor should be up
    When I delete the "Webship test push" monitor
    Then the monitor list should not show "Webship test push"

  Scenario: The app answers its entry page
    Given the API base URL is "/"
    When I send a GET request to "/api/entry-page"
    Then the API response code should be 200
    And the API response should contain "entryPage"
