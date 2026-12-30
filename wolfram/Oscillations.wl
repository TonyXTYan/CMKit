(* Independent pendulum waves use the numerical period of a one-metre bob. *)
Get[FileNameJoin[{DirectoryName[$InputFileName], "Pendulum.wl"}]];
BeginPackage["CMKit`Oscillations`"];
CoupledMotion::usage = "CoupledMotion[{mass,spring,coupling},{x1,x2,v1,v2},t] gives the state and energies in SI units.";
CoupledStability::usage = "CoupledStability[a,b,c,d,g,h] tests strict decay for stiffness {{a,b},{c,d}} in inverse seconds squared and damping 2 diag(g,h) in inverse seconds.";
PendulumWave::usage = "PendulumWave[count,firstCycles,duration,amplitude,gravity,steps] tunes a row of bobs.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
positiveQ[x_] := realQ[x] && TrueQ[x > 0];

CoupledMotion[system_,state_,t_] := Module[
  {m,k,c,x,y,u,v,mode,even,odd,left,right,energy,values},
  If[!ListQ[system] || Length[system] != 3 || !VectorQ[system,realQ] ||
     !ListQ[state] || Length[state] != 4 || !VectorQ[state,realQ] || !realQ[t], Return[$Failed]];
  {m,k,c} = system; {x,y,u,v} = state;
  If[m <= 0 || k <= 0 || c < 0, Return[$Failed]];
  mode[sign_,omega_] := Module[{a=(x+sign y)/2, b=(u+sign v)/2},
    {a Cos[omega t] + b Sin[omega t]/omega, b Cos[omega t] - a omega Sin[omega t]}];
  even = mode[1,Sqrt[k/m]]; odd = mode[-1,Sqrt[(k+2 c)/m]];
  left = even + odd; right = even - odd;
  energy[p_] := (m p[[2]]^2 + k p[[1]]^2)/2;
  values = {energy[left], energy[right], c (right[[1]]-left[[1]])^2/2};
  If[!VectorQ[values,realQ], Return[$Failed]];
  <|"state" -> {left[[1]], right[[1]], left[[2]], right[[2]]},
    "energy1" -> values[[1]], "energy2" -> values[[2]], "couplingEnergy" -> values[[3]]|>
];

CoupledStability[a_,b_,c_,d_,g_,h_] := Module[
  {prod,upper,s,t,u,v,r,y,z,shift,left,right,k,w,w2,lo,mid,hi,scale,lower},
  If[!VectorQ[{a,d,g,h},positiveQ] || !VectorQ[{b,c},realQ], Return[$Failed]];
  prod = b c; upper = a d;
  If[!realQ[prod] || !positiveQ[upper] || (prod == 0 && b != 0 && c != 0), Return[$Failed]];
  {s,t,u,v} = If[g >= h,{g,h,d,a},{h,g,a,d}];
  r = t/s; y = (v-u)/(1+r);
  If[r < 2^-1022,
    z = 2 (y (Sqrt[t]/2)/Sqrt[s]); shift = z Sqrt[t]/Sqrt[s]; left = z; right = z,
    shift = y r; left = y; right = shift];
  k = 1;
  If[u+shift < 2^-1022,
    k = 2^54; shift = If[r < 2^-1022,left k Sqrt[t]/Sqrt[s],left k r]];
  w = u k+shift; w2 = w/k;
  If[!positiveQ[w2], Return[$Failed]];
  {lo,mid,hi} = Sort[{s/k,t,w}, Less];
  scale = If[left right < 1 && Min[lo hi,lo hi mid] < 2^-1022,2^54,1];
  lower = -(left scale right + lo scale hi mid 4)/scale;
  If[!positiveQ[-lower], Return[$Failed]];
  <|"product" -> prod, "lower" -> lower, "upper" -> upper, "omega2" -> w2,
    "stable" -> (lower < prod < upper)|>
];

PendulumWave[count_,first_,duration_,a_,g_,steps_:1024] := Module[{unit,periods,lengths},
  If[!IntegerQ[count] || count < 1 || count > 10000 || !IntegerQ[first] || first < 1 ||
     first+count > 2^53 || !positiveQ[duration] || !realQ[a] || a == 0, Return[$Failed]];
  unit = CMKit`Pendulum`NumericalPeriod[a,1,g,steps];
  If[!positiveQ[unit], Return[$Failed]];
  periods = duration / Range[first,first+count-1];
  lengths = (periods/unit)^2;
  If[!VectorQ[lengths,positiveQ], Return[$Failed]];
  Table[<|"cycles" -> first+i-1, "period" -> periods[[i]], "length" -> lengths[[i]]|>, {i,count}]
];
End[];
EndPackage[];
