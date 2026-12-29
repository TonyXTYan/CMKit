(* One row per point mass, any positive dimension. See docs/nbody.md. *)
BeginPackage["CMKit`NBody`"];
PairForces::usage = "PairForces[q,v,pair,edges] sums equal and opposite forces. pair[i,j,dr,dv] gives the force on i. Use None for v and Automatic for all pairs.";
NBodyDerivative::usage = "NBodyDerivative[m,q,v,t,force] gives {dq/dt,dv/dt} using force[t,q,v].";
NBodyRK4::usage = "NBodyRK4[m,q,v,t,dt,force] takes a classical RK4 step using force[t,q,v].";
NBodyVerlet::usage = "NBodyVerlet[m,q,v,dt,force] takes a velocity Verlet step using position-only force[q].";
NBodyTotals::usage = "NBodyTotals[m,q,v] gives kinetic energy, centre of mass, momentum and angular momentum about the origin.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
rowsQ[q_] := MatrixQ[q,realQ] && Length[q] > 0 && Length[First[q]] > 0;
matchQ[q_,v_] := Dimensions[q] === Dimensions[v] && rowsQ[v];
validQ[m_,q_,v_] := rowsQ[q] && matchQ[q,v] && Length[m] == Length[q] &&
  VectorQ[m,Function[x,realQ[x] && TrueQ[x > 0]]];
edgeQ[e_,n_] := ListQ[e] && Length[e] == 2 && e[[1]] != e[[2]] &&
  VectorQ[e,Function[x,IntegerQ[x] && 1 <= x <= n]];

PairForces[q_,v_,pair_,edges_:Automatic] := Module[{n,d,total,add,i,j,e},
  If[!rowsQ[q] || (v =!= None && !matchQ[q,v]), Return[$Failed]];
  {n,d} = Dimensions[q];
  total = ConstantArray[0,{n,d}];
  add[a_,b_] := Module[{dr,dv,f},
    dr = q[[b]]-q[[a]];
    dv = If[v === None, None, v[[b]]-v[[a]]];
    If[!VectorQ[dr,realQ] || (dv =!= None && !VectorQ[dv,realQ]), Throw[$Failed]];
    f = pair[a,b,dr,dv];
    If[!VectorQ[f,realQ] || Length[f] != d, Throw[$Failed]];
    total[[a]] = total[[a]]+f;
    total[[b]] = total[[b]]-f
  ];
  Catch[
    If[edges === Automatic,
      Do[add[i,j],{i,1,n},{j,i+1,n}],
      If[!ListQ[edges] || !And @@ (edgeQ[#,n]& /@ edges) ||
         Length[DeleteDuplicates[Sort /@ edges]] != Length[edges], Throw[$Failed]];
      Do[add[e[[1]],e[[2]]],{e,edges}]
    ];
    If[rowsQ[total],total,$Failed]
  ]
];

accel[m_,q_,f_] := If[matchQ[q,f], MapThread[Divide,{f,m}], $Failed];
NBodyDerivative[m_,q_,v_,t_,force_] := Module[{a},
  If[!validQ[m,q,v] || !realQ[t], Return[$Failed]];
  a = accel[m,q,force[t,q,v]];
  If[matchQ[q,a],{v,a},$Failed]
];

NBodyRK4[m_,q_,v_,t_,h_,force_] := Module[{z={q,v},mid,end,stage,a,b,c,d,result},
  If[!validQ[m,q,v] || !realQ[t] || !realQ[h], Return[$Failed]];
  If[h == 0, Return[z]];
  mid = t+h/2; end = t+h;
  If[!realQ[end] || TrueQ[mid-t == 0] || TrueQ[mid-end == 0], Return[$Failed]];
  stage[state_,time_] := NBodyDerivative[m,state[[1]],state[[2]],time,force];
  a = stage[z,t]; If[a === $Failed, Return[$Failed]];
  b = stage[z+h a/2,mid]; If[b === $Failed, Return[$Failed]];
  c = stage[z+h b/2,mid]; If[c === $Failed, Return[$Failed]];
  d = stage[z+h c,end]; If[d === $Failed, Return[$Failed]];
  result = z+h (a/6 + b/3 + c/3 + d/6);
  If[validQ[m,result[[1]],result[[2]]], result, $Failed]
];

NBodyVerlet[m_,q_,v_,h_,force_] := Module[{a,mid,next,last},
  If[!validQ[m,q,v] || !realQ[h], Return[$Failed]];
  If[h == 0, Return[{q,v}]];
  a = accel[m,q,force[q]]; If[!matchQ[q,a], Return[$Failed]];
  mid = v+h a/2; next = q+h mid;
  If[!validQ[m,next,mid], Return[$Failed]];
  a = accel[m,next,force[next]]; If[!matchQ[q,a], Return[$Failed]];
  last = mid+h a/2;
  If[matchQ[q,last],{next,last},$Failed]
];
NBodyTotals[m_,q_,v_] := Module[{p,w,k,centre,momentum,angular,d},
  If[!validQ[m,q,v], Return[$Failed]];
  p = MapThread[Times,{m,v}];
  w = m/Max[m];
  k = Total[Flatten[p (v/2)]];
  centre = Total[MapThread[Times,{w/Total[w],q}]];
  momentum = Total[p];
  d = Length[First[q]];
  angular = Table[Total[q[[All,a]] p[[All,b]] - q[[All,b]] p[[All,a]]],{a,d},{b,d}];
  If[!VectorQ[Flatten[{k,centre,momentum,angular}],realQ], Return[$Failed]];
  <|"kinetic"->k, "centre"->centre, "momentum"->momentum, "angular"->angular|>
];
End[];
EndPackage[];
