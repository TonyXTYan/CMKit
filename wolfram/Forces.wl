(* dr = q[[j]] - q[[i]]. Each pair returns the force on i and its energy. *)
BeginPackage["CMKit`Forces`"];
Gravity::usage = "Gravity[dr,G,mi,mj,eps] uses Plummer softening eps, default 0.";
Coulomb::usage = "Coulomb[dr,k,qi,qj] uses signed charges.";
SpringForce::usage = "SpringForce[dr,k,rest,cubic] uses linear and cubic tension.";
LennardJones::usage = "LennardJones[dr,epsilon,sigma] uses the 12-6 potential.";
MorseForce::usage = "MorseForce[dr,depth,width,rest] sets the potential at infinity to zero.";
UniformForce::usage = "UniformForce[mass,acceleration] returns an external force.";
DragForce::usage = "DragForce[v,linear,quadratic] uses velocity relative to the medium.";
LorentzForce::usage = "LorentzForce[v,charge,electric,magnetic] uses three-dimensional vectors.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
vecQ[x_] := ListQ[x] && Length[x] > 0 && VectorQ[x,realQ];
checked[x_] := If[vecQ[x],x,$Failed];
radial[x_,r_,s_,e_] := Module[{f},
  If[!realQ[s] || !realQ[e] || (r == 0 && s != 0), Return[$Failed]];
  f = If[r == 0, 0 x, s (x/r)];
  If[vecQ[f], <|"force" -> f, "energy" -> e|>, $Failed]
];

Gravity[x_,g_,m_,n_,eps_:0] := Module[{r,e},
  If[!vecQ[x] || !vecQ[{g,m,n,eps}] || Min[g,m,n] <= 0 || eps < 0, Return[$Failed]];
  r = Norm[Append[x,eps]];
  If[r == 0, Return[$Failed]];
  e = -g m n/r;
  radial[x,r,-e/r,e]
];
Coulomb[x_,k_,a_,b_] := Module[{r,e},
  If[!vecQ[x] || !vecQ[{k,a,b}] || k <= 0, Return[$Failed]];
  r = Norm[x];
  If[r == 0, Return[$Failed]];
  e = k a b/r;
  radial[x,r,-e/r,e]
];
SpringForce[x_,k_,l_:0,c_:0] := Module[{r,d},
  If[!vecQ[x] || !vecQ[{k,l,c}] || k <= 0 || Min[l,c] < 0, Return[$Failed]];
  r = Norm[x]; d = r-l;
  radial[x,r,k d+c d^3,k d^2/2+c d^4/4]
];
LennardJones[x_,eps_,sigma_] := Module[{r,z},
  If[!vecQ[x] || !vecQ[{eps,sigma}] || Min[eps,sigma] <= 0, Return[$Failed]];
  r = Norm[x];
  If[r == 0, Return[$Failed]];
  z = (sigma/r)^6;
  radial[x,r,24 eps z (1-2 z)/r,4 eps z (z-1)]
];
MorseForce[x_,d_,a_,l_] := Module[{r,z},
  If[!vecQ[x] || !vecQ[{d,a,l}] || Min[d,a,l] <= 0, Return[$Failed]];
  r = Norm[x];
  If[r == 0, Return[$Failed]];
  z = Exp[-a (r-l)];
  radial[x,r,2 a d z (1-z),d z (z-2)]
];
UniformForce[m_,a_] := If[realQ[m] && m > 0 && vecQ[a], checked[m a], $Failed];
DragForce[v_,b_,c_:0] := If[vecQ[v] && vecQ[{b,c}] && Min[b,c] >= 0,
  checked[-(b + c Norm[v]) v], $Failed];
LorentzForce[v_,q_,e_,b_] := If[realQ[q] && And @@ (vecQ[#] && Length[#] == 3 & /@ {v,e,b}),
  checked[q (e + Cross[v,b])], $Failed];
End[];
EndPackage[];
