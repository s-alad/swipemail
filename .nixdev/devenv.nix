{
  pkgs,
  lib,
  config,
  inputs,
  ...
}:

{
  # https://devenv.sh/basics/
  env.GREET = "devenv";

  # https://devenv.sh/packages/
  packages = [ pkgs.git ];

  # https://devenv.sh/languages/
  languages.javascript.enable = true;
  languages.javascript.package = pkgs.nodejs_26;
  languages.javascript.npm.enable = true;
  languages.python.enable = true;
  languages.python.package = pkgs.python3.withPackages (ps: [
    ps.scikit-learn
    ps.psycopg
    ps.pgvector
  ]);

  # https://devenv.sh/processes/
  processes.server.exec = "cd $DEVENV_ROOT/.. && npm -w server run dev";
  processes.server.after = [ "db:migrate" ];
  processes.learner.exec = "python $DEVENV_ROOT/../learner/learner.py";
  processes.learner.after = [ "db:migrate" ];
  processes.expo.exec = "adb reverse tcp:3000 tcp:3000; adb reverse tcp:8081 tcp:8081; cd $DEVENV_ROOT/../app && npx expo start";

  # https://devenv.sh/services/
  services.postgres = {
    enable = true;
    listen_addresses = "127.0.0.1";
    extensions = extensions: [ extensions.pgvector ];
    initialDatabases = [ { name = "swipemail"; } ];
  };
  env.DATABASE_URL = "postgres://localhost/swipemail";
  env.EXPO_IMAGE_UTILS_NO_SHARP = "1";
  env.LD_LIBRARY_PATH = lib.makeLibraryPath [ pkgs.zlib ];

  # https://devenv.sh/scripts/
  scripts.rebuild.exec = "cd $DEVENV_ROOT/../app && npx expo prebuild -p android --no-install && npx expo run:android --no-bundler";
  scripts.hello.exec = ''
    echo hello from $GREET
  '';

  # https://devenv.sh/basics/
  enterShell = ''
    echo " ▸ devenv online"
  '';

  # https://devenv.sh/tasks/
  tasks."db:migrate" = {
    exec = "cd $DEVENV_ROOT/.. && npm -w server run db:migrate";
    after = [ "devenv:processes:postgres" ];
  };

  # https://devenv.sh/tests/
  enterTest = ''
    echo "Running tests"
    git --version | grep --color=auto "${pkgs.git.version}"
  '';

  # https://devenv.sh/git-hooks/
  # git-hooks.hooks.shellcheck.enable = true;

  # See full reference at https://devenv.sh/reference/options/
}
