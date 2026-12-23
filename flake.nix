{
  description = "Delivers expected email to the coding agent working on its task";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs = { nixpkgs, ... }:
    let
      systems = [ "aarch64-darwin" "x86_64-darwin" "aarch64-linux" "x86_64-linux" ];
      package = system: nixpkgs.legacyPackages.${system}.callPackage ./package.nix { };
    in {
      packages = nixpkgs.lib.genAttrs systems (system: { default = package system; });
      checks = nixpkgs.lib.genAttrs systems (system: { default = package system; });
      homeManagerModules.default = import ./home-manager.nix;
    };
}
