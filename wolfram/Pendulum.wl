(* Fixed pivot, angle in radians from vertically down, SI units. *)
BeginPackage["CMKit`Pendulum`"];
PendulumAcceleration::usage = "PendulumAcceleration[angle,l,g] gives angular acceleration.";
SpecificEnergy::usage = "SpecificEnergy[{angle,rate},l,g] gives energy per mass in J/kg.";
PendulumStep::usage = "PendulumStep[{angle,rate},dt,l,g] takes one classical RK4 step.";
SmallAnglePeriod::usage = "SmallAnglePeriod[l,g] gives the limiting period in seconds.";
AnalyticalPeriod::usage = "AnalyticalPeriod[a,l,g,k] evaluates K via k[Cos[a/2]], using the complementary modulus.";
NumericalPeriod::usage = "NumericalPeriod[a,l,g,n] times a swing released from rest with n steps per small-angle period (default 1024).";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
positiveQ[x_] := realQ[x] && TrueQ[x > 0];
validQ[l_,g_] := positiveQ[l] && positiveQ[g];
stateQ[x_] := ListQ[x] && Length[x] == 2 && VectorQ[x,realQ];
finite[x_] := If[realQ[x], x, $Failed];
librationQ[a_] := realQ[a] && TrueQ[Abs[a] < Pi];

PendulumAcceleration[a_,l_,g_] := If[validQ[l,g] && realQ[a], finite[-Sin[a] g/l], $Failed];
SpecificEnergy[x_,l_,g_] := If[validQ[l,g] && stateQ[x],
  finite[(l x[[2]])^2/2 + 2 g l Sin[x[[1]]/2]^2], $Failed];

advance[{q_,v_},h_,f_] := Module[{a,b,c,d,u,w,z},
  a = f[q];
  u = v + h a/2; b = f[q + h v/2];
  w = v + h b/2; c = f[q + h u/2];
  z = v + h c; d = f[q + h w];
  {q + h (v + 2 u + 2 w + z)/6, v + h (a + 2 b + 2 c + d)/6}
];
PendulumStep[x_,dt_,l_,g_] := Module[{result},
  If[!validQ[l,g] || !stateQ[x] || !realQ[dt], Return[$Failed]];
  result = advance[x,dt,Function[q,-Sin[q] g/l]];
  If[stateQ[result], result, $Failed]
];
SmallAnglePeriod[l_,g_] := If[validQ[l,g], finite[2 Pi Sqrt[l]/Sqrt[g]], $Failed];
AnalyticalPeriod[a_,l_,g_,k_] := Module[{value},
  If[!validQ[l,g] || !librationQ[a], Return[$Failed]];
  value = k[Cos[a/2]];
  If[positiveQ[value], finite[4 Sqrt[l]/Sqrt[g] value], $Failed]
];

(* Displacement from release in units of time Sqrt[l/g]. Expand Sin[amp-q]
   so small q still drives the motion for releases close to the upright. *)
NumericalPeriod[a_,l_,g_,n_:1024] := Module[
  {amp,t,s,c,h,x={0.,0.},next,i=0,acc,lo=0.,hi=1.,mid},
  If[!validQ[l,g] || !librationQ[a] || !IntegerQ[n] || n < 16 || n > 2^20, Return[$Failed]];
  t = N[SmallAnglePeriod[l,g]];
  amp = N[Abs[a]];
  If[amp < 2.^(-26), Return[t]];
  s = Sin[amp]; c = Cos[amp];
  acc = Function[q,s Cos[q] - c Sin[q]];
  h = N[2 Pi/n];
  While[i < 8 n,
    next = advance[x,h,acc];
    If[next[[1]] >= amp, Break[]];
    x = next; i++
  ];
  If[i >= 8 n, Return[$Failed]];
  Do[
    mid = (lo + hi)/2;
    If[First[advance[x,mid h,acc]] < amp, lo = mid, hi = mid],
    {48}];
  finite[t (4 (i+hi)/n)]
];
End[];
EndPackage[];
