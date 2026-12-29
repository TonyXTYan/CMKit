Get["wolfram/Chain.wl"];
assert[expr_] := If[!TrueQ[expr], Print["Chain check failed: ", expr]; Exit[1]];
mode = ChainMode[3,2,2,1];
assert[mode["omega"] == 1 && mode["shape"] == {1,0,-1}/Sqrt[2]];
rows = ChainProjection[{1,0,-1},{0,0,0},2,1];
assert[(#["energy"] & /@ rows) == {0,2,0}];
state = ChainMotion[{1,0,-1},{0,0,0},Pi/2,2,1];
assert[state["x"] == {0,0,0} && state["v"] == {-1,0,1}];
single = ChainMotion[{2},{3},Pi/4,1,2];
assert[single["x"] == {3/2} && single["v"] == {-4}];

(* Compare with kinetic energy plus the energy in all four springs. *)
x = {1., 0.3, -0.8}; v = {0.4, -0.2, 0.9};
energy[p_,s_] := Module[{z = Join[{0},p,{0}],d},
  d = Rest[z] - Most[z]; s.s + 3 d.d/2];
e = energy[x,v];
rows = ChainProjection[x,v,2,3];
assert[Abs[Total[#["energy"] & /@ rows] - e] < 10^-12];
state = ChainMotion[x,v,0.7,2,3];
assert[Abs[energy[state["x"], state["v"]] - e] < 10^-12];
assert[ChainMode[3,0,1,1] === $Failed];
assert[ChainProjection[{1},{},1,1] === $Failed];
assert[ChainMotion[{1},{0},Infinity,1,1] === $Failed];
Print["Chain modes, motion and energy checks passed"];
