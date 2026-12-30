(* Inertial frame, unit mass, SI units. The applied force is minus F. *)
BeginPackage["CMKit`InvertedOscillator`"];
InvertedOscillator::usage = "InvertedOscillator[x,v,rate,maxForce,t] gives the recovery status, time and state at time t under fastest opposition followed by release.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
(* The atanh form retains small arguments even at machine precision. *)
timeToLine[a_, b_, rate_] := Which[
  (MachineNumberQ[a] || MachineNumberQ[b]) && a < 10^-16 b, a/(b rate),
  MachineNumberQ[a/b] && a < b/2, 2 ArcTanh[(a/b)/(2-a/b)]/rate,
  True, Log[b/(b-a)]/rate];
(* Keep differences from one for small positive or negative arguments. *)
expm1[u_] := If[MachineNumberQ[u] && Abs[u] < 1/2,
  2 Exp[u/2] Sinh[u/2], Exp[u]-1];
InvertedOscillator[x_, v_, rate_, maxForce_, t_] := Module[
  {b, g, d, a, status, capture, target, force, u, released, pulse, free, impulse, pos=x, vel=v},
  If[!VectorQ[{x,v,rate,maxForce,t},realQ] || !TrueQ[rate>0 && maxForce>0 && t>=0],
     Return[$Failed]];
  b = If[rate < 1, maxForce/(2 rate)/rate, maxForce/rate/rate/2];
  g = (x+v/rate)/2; d = (x-v/rate)/2; a = Abs[g];
  If[!VectorQ[{g,d,b},realQ] || !TrueQ[b>0], Return[$Failed]];
  (* Compare the signed gap rather than asking for approximate equality. *)
  status = Switch[Sign[b-a], 1, "recoverable", 0, "boundary", -1, "escaping", _, Return[$Failed]];
  capture = If[status=="recoverable", timeToLine[a,b,rate], Infinity];
  If[status == "recoverable" && (!realQ[capture] || (a > 0 && Sign[capture] == 0)), Return[$Failed]];
  target = Sign[g] b;
  released = status == "recoverable" && TrueQ[Sign[t-capture] >= 0];
  force = If[released, 0, Sign[g] maxForce];
  If[t>0,
    pulse = If[released,capture,t]; u = rate pulse;
    If[MachineNumberQ[u] && u < 10^-8,
      (* Keep the physical impulse even if rate times pulse underflows. *)
      free = Which[rate > 1, (rate u) x, pulse > 1, (rate x) u, True, ((rate x) rate) pulse];
      impulse = free - Sign[g] maxForce pulse;
      pos = x + pulse (v + impulse/2);
      If[released, pos *= Exp[-rate (t-capture)]; vel = -rate pos; g = 0,
        vel = v + impulse;
        If[status!="boundary", g += If[u < 10^-16, -(target rate) t, (g-target) expm1[u]]]],
      d = d Exp[-u] - target expm1[-u];
      If[released, g = 0; d *= Exp[-rate (t-capture)],
         If[status!="boundary", g += (g-target) expm1[u]]];
      pos = g+d; vel = rate (g-d)]];
  If[!VectorQ[{pos,vel,g,force},realQ], Return[$Failed]];
  <|"status"->status, "bound"->b, "captureTime"->capture, "x"->pos,
    "v"->vel, "growing"->g, "force"->force|>
];
End[];
EndPackage[];
