Get["wolfram/Spatial.wl"];
assert[expr_] := If[!TrueQ[expr], Print["Spatial check failed: ",expr]; Exit[1]];
m = {1,2,3,4}; q = {{0,0},{1,0},{10,0},{11,0}};
direct = PairForces[q,None, Function[{i,j,dr,dv}, Gravity[dr,1,m[[i]],m[[j]],1]["force"]]];
assert[BarnesHutForces[m,q,1,1,0] == direct];
assert[BarnesHutForces[m,q,1,1,1/100] == direct];
(* The target sees mass 2 at one metre and a monopole of mass 7 at 74/7 m. *)
assert[First[BarnesHutForces[m,q,1,0,100]] == {2+7/(74/7)^2,0}];
assert[BarnesHutForces[{2},{{1,0,0}},1] == {{0,0,0}}];
assert[BarnesHutForces[{1,1},{{0,0},{0,0}},1,1] == {{0,0},{0,0}}];
assert[BarnesHutForces[{1,1},{{0,0},{0,0}},1] === $Failed];
assert[CutoffPairs[{{-1,0},{0,0},{1,0},{1,1}},1] == {{1,2},{2,3},{3,4}}];
assert[CutoffPairs[q,0] === $Failed];
r = GravityHermiteStep[{1/2,1/2},{{0.5,0},{-0.5,0}},{{0,0.5},{0,-0.5}},0.1,1];
assert[Norm[r[[1,1]] - {Cos[0.1],Sin[0.1]}/2] < 10^-7];
Print["Tree, cutoff and Hermite checks passed"];
