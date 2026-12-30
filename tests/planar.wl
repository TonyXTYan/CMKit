(* The same answers as symbolic/planar.py, by numbers. Optional: CMKit needs no Wolfram Language. *)
near[a_, b_, tol_] := If[Abs[a - b] > tol, Print["differs: ", {a, b}]; Exit[1]];
near[4 EllipticK[Sin[1/2.]^2], 2 Pi/ArithmeticGeometricMean[1, Cos[1/2.]], 10^-10];
near[Module[{s = NDSolveValue[{y''[t] == 9.81/1.5 y[t], y[0] == .45, y'[0] == 0}, y, {t, 0, 3}]}, t /. FindRoot[s[t] == 1.5, {t, .9}]],
  Sqrt[1.5/9.81] ArcCosh[1.5/.45], 10^-6];
near[Module[{s = NDSolveValue[{D[r[t]^3 v[t], t] == r[t]^3, r'[t] == v[t], r[0] == 10^-6, v[0] == 0}, v, {t, 0, 5}]}, s'[5]], 1/7, 10^-6];
near[FindMinValue[{ArcSin[1.52 Sin[b]] + ArcSin[1.52 Sin[Pi/3 - b]] - Pi/3, .4 < b < .65}, {b, .45}], 2 ArcSin[1.52 Sin[Pi/6]] - Pi/3, 10^-9];
near[Module[{s = NDSolveValue[{u''[f] + u[f] == u[f]^(-1/2), u[0] == 1.0001, u'[0] == 0}, u, {f, 0, 12}]}, f /. FindRoot[s'[f] == 0, {f, 5.13}]],
  2 Pi/Sqrt[3/2], 10^-3];
Print["The sandbox's answers agree"];
