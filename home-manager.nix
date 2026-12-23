{ config, lib, pkgs, ... }:

let
  cfg = config.services.agent-email;
  settings = lib.filterAttrs (_: value: value != null) {
    AGENT_EMAIL_URL = cfg.url;
    AGENT_EMAIL_TOKEN_COMMAND = builtins.toJSON cfg.tokenCommand;
    AGENT_EMAIL_CLAUDE_COMMAND = builtins.toJSON cfg.claudeCommand;
    AGENT_EMAIL_MODEL = cfg.model;
    AGENT_EMAIL_READ_COMMAND = cfg.readCommand;
  };
  executable = pkgs.symlinkJoin {
    name = "agent-email-configured";
    paths = [ cfg.package ];
    nativeBuildInputs = [ pkgs.makeWrapper ];
    postBuild = ''
      wrapProgram "$out/bin/agent-email" ${lib.escapeShellArgs (lib.flatten
        (lib.mapAttrsToList (key: value: [ "--set-default" key value ]) settings))}
    '';
    meta.mainProgram = "agent-email";
  };
in {
  options.services.agent-email = {
    enable = lib.mkEnableOption "the Agent Email CLI";
    package = lib.mkOption {
      type = lib.types.package;
      default = pkgs.callPackage ./package.nix { };
      description = "Agent Email package to install.";
    };
    url = lib.mkOption {
      type = lib.types.str;
      description = "Address of the Agent Email service.";
    };
    tokenCommand = lib.mkOption {
      type = lib.types.listOf lib.types.str;
      description = "Command that prints this machine's Agent Email token.";
    };
    claudeCommand = lib.mkOption {
      type = lib.types.listOf lib.types.str;
      default = [ "claude" ];
      description = "Command that runs Claude for description checks.";
    };
    model = lib.mkOption {
      type = lib.types.str;
      default = "haiku";
      description = "Claude model for description checks.";
    };
    readCommand = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      description = "Command shown to agents for reading a message; {id} is the Gmail message ID.";
    };
    worker = {
      enable = lib.mkEnableOption "the worker that checks descriptions and delivers matches on this machine";
      path = lib.mkOption {
        type = lib.types.str;
        default = "${config.home.profileDirectory}/bin:/usr/bin:/bin:/usr/sbin:/sbin";
        description = "PATH holding agent-wake, soma and Claude.";
      };
      launchdLabel = lib.mkOption {
        type = lib.types.str;
        default = "org.agent-email.worker";
        description = "Label for the macOS login worker.";
      };
    };
  };

  config = lib.mkIf cfg.enable (lib.mkMerge [
    { home.packages = [ executable ]; }
    (lib.mkIf (cfg.worker.enable && pkgs.stdenv.hostPlatform.isDarwin) {
      launchd.agents.agent-email = {
        enable = true;
        config = {
          Label = cfg.worker.launchdLabel;
          ProgramArguments = [ (lib.getExe executable) "worker" ];
          EnvironmentVariables.PATH = cfg.worker.path;
          RunAtLoad = true;
          KeepAlive = true;
          ThrottleInterval = 30;
          StandardErrorPath = "${config.home.homeDirectory}/Library/Logs/agent-email.log";
        };
      };
    })
  ]);
}
