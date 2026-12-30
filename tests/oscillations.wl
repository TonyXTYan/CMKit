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

Do[
  r = CoupledStability[1,1,p,4,1/2,1];
  assert[r["product"] == p && r["lower"] == -6 && r["upper"] == 4 && r["omega2"] == 2];
  assert[r["stable"] === (-6 < p < 4)];
  assert[r === CoupledStability[4,p,1,1,1,1/2]],
  {p,{-61/10,-6,-59/10,-3,0,39/10,4,41/10}}];
assert[CoupledStability[1,1,1,4,0,1] === $Failed];
assert[CoupledStability[1,I,1,4,1,1] === $Failed];
assert[CoupledStability[10^300,1,-1/2,10^-300,10^300,10^-300]["stable"] === True];
assert[CoupledStability[2^-510,1,0,2^-510,2^-283,2^-283]["lower"] == -2^-1074];
r = CoupledStability[2^150,1,0,2^-1074,2^800,2^-426];
assert[Abs[r["lower"]/(-5/4 2^-698)-1] < 2 10^-14];
Print["Coupled stability interval and boundary cases passed"];
