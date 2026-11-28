Feature: An Uptime Kuma app on Docker Compose, Podman and Kubernetes
  The builder builds on DDEV by default, and with --runtime on Docker Compose, Podman or a Kubernetes cluster. An app
  built there has the row a DDEV project has: its state, its own address and the runtime's menu, and Uptime Kuma's own
  server serves it, from its official image.

  # Each scenario drives a real app of that runtime, built with cmd-uptime-kuma-project.sh --runtime: the first running
  # one the workspace holds. Without one it is skipped, with the reason. In the plugin's CI the Docker Compose app is
  # the one the manifest's featuresSite builds: ci-uptime-kuma.

  @needs-runtime-docker @needs-platform-uptimekuma
  Scenario: An Uptime Kuma app built on Docker Compose runs at its own address, with the DOCKER menu
    Given I am on the folder of the "docker" site
     Then the row of the "docker" site should show "Running"
      And the row of the "docker" site should link to the address of its runtime
      And the address of the "docker" site should answer
      And the row of the "docker" site should carry the "DOCKER" menu and no DDEV menu

  # The login form is drawn in the browser by Uptime Kuma's own web app, which its server serves; its button says
  # "Log in" on 2.x and "Login" on 1.23.
  @needs-runtime-docker @needs-platform-uptimekuma
  Scenario: The app on Docker Compose is Uptime Kuma's own: its login form
    Given I am on the folder of the "docker" site
     When I open "/dashboard" on the "docker" site
     Then "button[type='submit']" should contain text "Log" within 30 seconds

  @needs-runtime-podman @needs-platform-uptimekuma
  Scenario: An Uptime Kuma app built on Podman runs at its own address, with the PODMAN menu
    Given I am on the folder of the "podman" site
     Then the row of the "podman" site should show "Running"
      And the row of the "podman" site should link to the address of its runtime
      And the address of the "podman" site should answer
      And the row of the "podman" site should carry the "PODMAN" menu and no DDEV menu

  @needs-runtime-podman @needs-platform-uptimekuma
  Scenario: The app on Podman is Uptime Kuma's own: its login form
    Given I am on the folder of the "podman" site
     When I open "/dashboard" on the "podman" site
     Then "button[type='submit']" should contain text "Log" within 30 seconds

  @needs-runtime-kubernetes @needs-platform-uptimekuma
  Scenario: An Uptime Kuma app built on Kubernetes runs at the address of its node, with the K8S menu
    Given I am on the folder of the "kubernetes" site
     Then the row of the "kubernetes" site should show "Running"
      And the row of the "kubernetes" site should link to the address of its runtime
      And the address of the "kubernetes" site should answer
      And the row of the "kubernetes" site should carry the "K8S" menu and no DDEV menu

  @needs-runtime-kubernetes @needs-platform-uptimekuma
  Scenario: The app on Kubernetes is Uptime Kuma's own: its login form
    Given I am on the folder of the "kubernetes" site
     When I open "/dashboard" on the "kubernetes" site
     Then "button[type='submit']" should contain text "Log" within 30 seconds
