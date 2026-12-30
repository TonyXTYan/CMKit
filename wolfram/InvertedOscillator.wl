(* Inertial frame, unit mass, SI units. The applied force is minus F. *)
BeginPackage["CMKit`InvertedOscillator`"];
InvertedOscillator::usage = "InvertedOscillator[x,v,rate,maxForce,t] gives the recovery status, time and state at time t under fastest opposition followed by release.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
(* The atanh form retains small arguments even at machine precision. *)
timeToLine[a_, b_, rate_] := If[MachineNumberQ[a/b] && a < b/2,
  2 ArcTanh[(a/b)/(2-a/b)]/rate, Log[b/(b-a)]/rate];
(* Keep differences from one for small positive or negative arguments. *)
expm1[u_] := If[MachineNumberQ[u] && Abs[u] < 1/2,
  2 Exp[u/2] Sinh[u/2], Exp[u]-1];
InvertedOscillator[x_, v_, rate_, maxForce_, t_] := Module[
  {b, g, d, a, status, capture, target, force, u, released, pos=x, vel=v},
  If[!VectorQ[{x,v,rate,maxForce,t},realQ] || !TrueQ[rate>0 && maxForce>0 && t>=0],
     Return[$Failed]];
  b = maxForce/(2 rate^2);
  g = (x+v/rate)/2; d = (x-v/rate)/2; a = Abs[g];
  If[!VectorQ[{g,d,b},realQ] || !TrueQ[b>0], Return[$Failed]];
  (* Compare the signed gap rather than asking for approximate equality. *)
  status = Switch[Sign[b-a], 1, "recoverable", 0, "boundary", -1, "escaping", _, Return[$Failed]];
  capture = If[status=="recoverable", timeToLine[a,b,rate], Infinity];
  target = Sign[g] b;
  released = status == "recoverable" && TrueQ[Sign[t-capture] >= 0];
  force = If[released, 0, Sign[g] maxForce];
  If[t>0,
    u = rate If[released,capture,t];
    d = d Exp[-u] - target expm1[-u];
    If[released, g = 0; d *= Exp[-rate (t-capture)],
       If[status!="boundary", g += (g-target) expm1[u]]];
    pos = g+d; vel = rate (g-d)];
  If[!VectorQ[{pos,vel,g,force},realQ], Return[$Failed]];
  <|"status"->status, "bound"->b, "captureTime"->capture, "x"->pos,
    "v"->vel, "growing"->g, "force"->force|>
];
End[];
EndPackage[];
