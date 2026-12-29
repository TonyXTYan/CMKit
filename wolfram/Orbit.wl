(* Relative planar motion, SI units, mu = G (m1 + m2). *)
BeginPackage["CMKit`Orbit`"];
OrbitStep::usage = "OrbitStep[{x,y,vx,vy},dt,mu] advances by velocity Verlet.";
OrbitInvariants::usage = "OrbitInvariants[state,mu] gives specific energy, angular momentum, eccentricity and class.";
CircularSpeed::usage = "CircularSpeed[r,mu] gives the circular speed.";
EscapeSpeed::usage = "EscapeSpeed[r,mu] gives the escape speed.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
posQ[x_] := realQ[x] && TrueQ[x > 0];
validQ[z_, mu_] := posQ[mu] && ListQ[z] && Length[z] == 4 && VectorQ[z, realQ] &&
  posQ[Norm[Take[z, 2]]];
CircularSpeed[r_, mu_] := If[posQ[r] && posQ[mu], Sqrt[mu/r], $Failed];
EscapeSpeed[r_, mu_] := If[posQ[r] && posQ[mu], Sqrt[2 mu/r], $Failed];

OrbitInvariants[z_, mu_] := Module[{x, y, u, v, r, en, j, e, kind, tol = 64/2^52},
  If[!validQ[z, mu], Return[$Failed]];
  {x, y, u, v} = z;
  r = Norm[{x, y}];
  en = (u^2 + v^2)/2 - mu/r;
  j = x v - y u;
  e = Norm[{v, -u} j/mu - {x, y}/r];
  If[!VectorQ[{en, j, e}, realQ], Return[$Failed]];
  kind = Which[j == 0, "radial", e <= tol, "circular",
    Abs[en] <= tol mu/r, "parabolic", en < 0, "elliptic", True, "hyperbolic"];
  <|"energy" -> en, "angularMomentum" -> j, "eccentricity" -> e, "kind" -> kind|>
];

OrbitStep[z_, dt_, mu_] := Module[{r, v, half, next, result},
  If[!validQ[z, mu] || !realQ[dt], Return[$Failed]];
  r = Take[z, 2]; v = Drop[z, 2];
  half = v - (dt/2) mu r/Norm[r]^3;
  next = r + dt half;
  If[!posQ[Norm[next]] || (Det[{r, v}] == 0 && r.next <= 0), Return[$Failed]];
  result = Join[next, half - (dt/2) mu next/Norm[next]^3];
  If[validQ[result, mu], result, $Failed]
];
End[];
EndPackage[];
