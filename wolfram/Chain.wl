(* n equal masses between fixed walls with n+1 equal springs, SI units. *)
BeginPackage["CMKit`Chain`"];
ChainMode::usage = "ChainMode[n,j,mass,spring] gives the angular frequency and unit shape of mode j.";
ChainProjection::usage = "ChainProjection[x,v,mass,spring] gives the modal coordinates and energies.";
ChainMotion::usage = "ChainMotion[x,v,t,mass,spring] propagates the state for t seconds.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
positiveQ[x_] := realQ[x] && TrueQ[x > 0];
shape[n_,j_] := Table[Sqrt[2/(n+1)] Sin[Pi i j/(n+1)], {i,n}];
frequency[n_,j_,m_,k_] := 2 Sqrt[k/m] Sin[Pi j/(2 (n+1))];

ChainMode[n_,j_,m_,k_] := Module[{w},
  If[!IntegerQ[n] || !IntegerQ[j] || !(1 <= j <= n <= 10000) ||
     !positiveQ[m] || !positiveQ[k], Return[$Failed]];
  w = frequency[n,j,m,k];
  If[!positiveQ[w], Return[$Failed]];
  <|"omega" -> w, "shape" -> shape[n,j]|>
];

ChainProjection[x_,v_,m_,k_] := Module[{n = Length[x], a, w, q, u, e},
  If[!ListQ[x] || !ListQ[v] || Length[v] != n || !(1 <= n <= 10000) ||
     !VectorQ[x,realQ] || !VectorQ[v,realQ] || !positiveQ[m] || !positiveQ[k], Return[$Failed]];
  Catch[Table[
    a = shape[n,j]; w = frequency[n,j,m,k];
    q = a.x; u = a.v; e = m (u^2 + w^2 q^2)/2;
    If[!positiveQ[w] || !VectorQ[{q,u,e},realQ], Throw[$Failed]];
    <|"omega" -> w, "q" -> q, "u" -> u, "energy" -> e|>,
    {j,n}]]
];

ChainMotion[x_,v_,t_,m_,k_] := Module[{rows,n,w,q,u,c,s,a,positions,speeds},
  If[!realQ[t], Return[$Failed]];
  rows = ChainProjection[x,v,m,k];
  If[rows === $Failed, Return[$Failed]];
  If[TrueQ[t == 0], Return[<|"x" -> x, "v" -> v|>]];
  n = Length[x];
  positions = speeds = ConstantArray[0,n];
  Do[
    w = rows[[j]]["omega"]; q = rows[[j]]["q"]; u = rows[[j]]["u"];
    c = Cos[w t]; s = Sin[w t]; a = shape[n,j];
    positions += a (q c + u s/w);
    speeds += a (u c - q w s),
    {j,n}];
  If[!VectorQ[positions,realQ] || !VectorQ[speeds,realQ], Return[$Failed]];
  <|"x" -> positions, "v" -> speeds|>
];
End[];
EndPackage[];
