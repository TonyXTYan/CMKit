Get["wolfram/Oscillations.wl"];
assert[expr_] := If[!TrueQ[expr], Print["Check failed: ", expr]; Exit[1]];
s = CoupledMotion[{1,1,3/2},{1,0,0,0},Pi];
assert[s["state"] == {0,-1,0,0}];
assert[s["energy1"] + s["energy2"] + s["couplingEnergy"] == 5/4];
assert[CoupledMotion[{1,1,-1},{1,0,0,0},Pi] === $Failed];
assert[PendulumWave[3,8,12,0,9.81] === $Failed];
bobs = PendulumWave[3,8,12,Pi/2,9.81,32];
assert[Length[bobs] == 3];
Do[
  assert[bob["period"] bob["cycles"] == 12];
  assert[Abs[7.416298709205488 Sqrt[bob["length"]/9.81] - bob["period"]] < 0.0001],
  {bob,bobs}];
Print["Normal modes and nonlinear wave tuning passed"];
