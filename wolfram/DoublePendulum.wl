(* State {theta1,theta2,omega1,omega2}, absolute angles from down, SI units. *)
BeginPackage["CMKit`DoublePendulum`"];
DoublePendulumDerivative::usage = "DoublePendulumDerivative[z,{m1,m2,l1,l2,g}] gives the time derivative.";
DoublePendulumEnergy::usage = "DoublePendulumEnergy[z,p] gives mechanical energy in joules.";
DoublePendulumStep::usage = "DoublePendulumStep[z,dt,p] takes a classical RK4 step.";
DoublePendulumSensitivity::usage = "DoublePendulumSensitivity[z,w,dt,n,p] measures finite-time log separation growth per second.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
stateQ[z_] := ListQ[z] && Length[z] == 4 && VectorQ[z, realQ];
validQ[z_, p_] := stateQ[z] && ListQ[p] && Length[p] == 5 &&
  VectorQ[p, Function[x, realQ[x] && TrueQ[x > 0]]];

DoublePendulumDerivative[z_, p_] := Module[{a,b,w,v,m,n,l,r,g,s,c,u,result},
  If[!validQ[z,p], Return[$Failed]];
  {a,b,w,v} = z; {m,n,l,r,g} = p;
  s = Sin[a-b]; c = Cos[a-b];
  u = (-m g Sin[a] - n s (g Cos[b] + r v^2 + c l w^2))/(m + n s^2);
  result = {w,v,u/l,(-g Sin[b] + l w^2 s - c u)/r};
  If[stateQ[result], result, $Failed]
];

DoublePendulumEnergy[z_, p_] := Module[{a,b,w,v,m,n,l,r,g,en},
  If[!validQ[z,p], Return[$Failed]];
  {a,b,w,v} = z; {m,n,l,r,g} = p;
  en = (m (l w)^2 + n ((l w + r v Cos[a-b])^2 + (r v Sin[a-b])^2))/2 +
    2 g ((m+n) l Sin[a/2]^2 + n r Sin[b/2]^2);
  If[realQ[en], en, $Failed]
];

DoublePendulumStep[z_, h_, p_] := Module[{a,b,c,d,result},
  If[!realQ[h], Return[$Failed]];
  a = DoublePendulumDerivative[z,p]; If[a === $Failed, Return[$Failed]];
  b = DoublePendulumDerivative[z + h a/2,p]; If[b === $Failed, Return[$Failed]];
  c = DoublePendulumDerivative[z + h b/2,p]; If[c === $Failed, Return[$Failed]];
  d = DoublePendulumDerivative[z + h c,p]; If[d === $Failed, Return[$Failed]];
  result = z + h (a + 2 b + 2 c + d)/6;
  If[stateQ[result], result, $Failed]
];

wrap[x_] := x - 2 Pi Round[x/(2 Pi)];
distance[d_, p_] := Norm[Join[wrap /@ Take[d,2], Sqrt[Take[p,{3,4}]/p[[5]]] Drop[d,2]]];
DoublePendulumSensitivity[z_, w_, dt_, n_, p_] := Module[{a=z,b=w,d0,d1},
  If[!validQ[z,p] || !stateQ[w] || !realQ[dt] || dt <= 0 || !IntegerQ[n] || n <= 0,
    Return[$Failed]];
  d0 = distance[a-b,p];
  If[!TrueQ[d0 > 0], Return[$Failed]];
  Do[
    a = DoublePendulumStep[a,dt,p]; b = DoublePendulumStep[b,dt,p];
    If[a === $Failed || b === $Failed, Break[]], {n}];
  If[a === $Failed || b === $Failed, Return[$Failed]];
  d1 = distance[a-b,p];
  If[TrueQ[d1 > 0], (Log[d1] - Log[d0])/(n dt), $Failed]
];
End[];
EndPackage[];
