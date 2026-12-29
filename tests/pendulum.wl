Get["wolfram/Pendulum.wl"];
assert[expr_] := If[!TrueQ[expr], Print["Check failed: ", expr]; Exit[1]];
assert[PendulumAcceleration[Pi/2,2,3] == -3/2];
assert[SpecificEnergy[{Pi/2,-4},2,3] == 38];
(* Exact separatrix for g/l=4 is 2 ArcTan[Sinh[2 t]]. *)
x = PendulumStep[{0.,4.},0.01,2,8];
assert[Norm[x - {2 ArcTan[Sinh[0.02]],4/Cosh[0.02]}] < 10^-9];
assert[SmallAnglePeriod[2,8] == Pi];
assert[Abs[NumericalPeriod[0,2,8]-Pi] < 10^-13];
assert[AnalyticalPeriod[0,2,8,Function[k, Pi/2]] == Pi];
(* Horizontal release, reference from the quadrature in tests/compare-periods.mjs. *)
assert[Abs[NumericalPeriod[-Pi/2,1,1,32]/7.4162987092054875 - 1] < 10^-5];
(* For k' near zero the leading term K ~ log(4/k') suffices. *)
amp = N[Pi] - 10.^-8;
t = AnalyticalPeriod[amp,1,1,Function[k,Log[4/k]]];
assert[Abs[t/(4 Log[8 10^8]) - 1] < 10^-7];
assert[Abs[NumericalPeriod[amp,1,1,16]/t - 1] < 0.0002];
assert[NumericalPeriod[Pi,1,1] === $Failed];
assert[NumericalPeriod[1,1,1,15] === $Failed];
assert[PendulumStep[{0,0},1,0,1] === $Failed];
assert[AnalyticalPeriod[0,1,1,Function[k,0]] === $Failed];
Print["Pendulum checks passed"];
