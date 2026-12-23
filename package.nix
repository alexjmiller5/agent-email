{ lib, python3, stdenvNoCC, makeWrapper }:

stdenvNoCC.mkDerivation {
  pname = "agent-email";
  version = "0.1.0";
  src = lib.fileset.toSource {
    root = ./client;
    fileset = ./client;
  };
  nativeBuildInputs = [ makeWrapper ];
  doCheck = true;
  nativeCheckInputs = [ python3 ];
  __darwinAllowLocalNetworking = true;
  checkPhase = "PYTHONDONTWRITEBYTECODE=1 python3 test_agent_email.py";
  installPhase = ''
    install -Dm644 agent-email $out/share/agent-email/agent-email
    makeWrapper ${lib.getExe python3} $out/bin/agent-email --add-flags $out/share/agent-email/agent-email
  '';
  meta = {
    description = "Delivers expected email to the coding agent working on its task";
    platforms = lib.platforms.unix;
    mainProgram = "agent-email";
  };
}
