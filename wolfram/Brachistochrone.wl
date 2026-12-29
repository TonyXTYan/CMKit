(* Two frictionless beads at rest at (0,0). Metres right and down, seconds, m/s². *)
BeginPackage["CMKit`Brachistochrone`"];
BrachistochroneRace::usage = "BrachistochroneRace[run,drop,gravity,elapsed] gives arrival times and positions on a cycloid and its chord.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
sineRatio[x_] := If[x == 0, 1., Sin[x]/x];

(* (a - Sin[a])/a^3 with a series near the cusp. *)
horizontal[a_] := If[a >= 0.25, (a - Sin[a])/a^3, With[{z = a^2},
  1/6 - z (1/120 - z (1/5040 - z (1/362880 - z (1/39916800 - z/6227020800))))]];

(* Bisect the smaller of the terminal angle and its distance from 2 Pi. *)
endpoint[x_, y_] := Module[{steep, ratio, lo = 0., hi, a, value, angle, norm},
  steep = x/y <= Pi/2;
  ratio = If[steep, x/y, Sqrt[y]/Sqrt[x]];
  hi = Min[N[Pi], If[steep,3,6] ratio];
  Do[
    a = (lo + hi)/2;
    value = If[steep, 2 a horizontal[a]/sineRatio[a/2]^2,
      Sin[a/2]/Sqrt[Pi - (a - Sin[a])/2]];
    If[value < ratio, lo = a, hi = a], {56}];
  angle = If[steep, hi, N[2 Pi] - hi];
  norm = If[steep, sineRatio[angle/2]^2/2, angle horizontal[angle]];
  {angle, hi, If[steep,y,x], norm}
];

BrachistochroneRace[run_,drop_,gravity_,elapsed_] := Module[
  {x,y,g,t,m,ts,tc,v,straight,result,angle,tail,scale,norm,u,a,px,s},
  If[!VectorQ[{run,drop,gravity,elapsed},realQ], Return[$Failed]];
  {x,y,g,t} = N[{run,drop,gravity,elapsed}];
  If[x < 0 || y <= 0 || g <= 0 || t < 0, Return[$Failed]];
  m = Max[x,y];
  ts = Sqrt[m]/Sqrt[g] (Sqrt[m]/Sqrt[y]) Sqrt[2 ((x/m)^2 + (y/m)^2)];
  If[!realQ[ts] || ts <= 0, Return[$Failed]];
  v = If[t >= ts, 1., t/ts];
  straight = {x v^2,y v^2};
  result[time_,point_] := <|"cycloidTime" -> time, "straightTime" -> ts,
    "cycloid" -> point, "straight" -> straight|>;
  If[x == 0, Return[result[ts,straight]]];
  {angle,tail,scale,norm} = endpoint[x,y];
  tc = Sqrt[scale]/Sqrt[norm]/Sqrt[g];
  If[t >= tc, Return[result[tc,{x,y}]]];
  u = t/tc;
  a = u angle;
  px = x u^3 horizontal[a]/horizontal[angle];
  s = If[a <= Pi, u sineRatio[a/2], 2 Sin[(tail + angle ((tc-t)/tc))/2]/angle];
  result[tc,{Min[x,px],scale s^2/(2 norm)}]
];
End[];
EndPackage[];
