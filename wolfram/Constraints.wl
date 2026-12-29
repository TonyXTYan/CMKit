(* Fixed distances in Cartesian coordinates. See docs/constraints.md. *)
BeginPackage["CMKit`Constraints`"];
Shake::usage = "Shake[m,q,trial,bonds] restores distances along mass-weighted bond directions at q.";
Rattle::usage = "Rattle[m,q,v,h,force,bonds] advances by constrained velocity Verlet under force[q].";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
sameQ[x_,y_] := MatrixQ[y,realQ] && Dimensions[x] === Dimensions[y];

prepare[m_,q_,bonds_] := Module[{n=Length[m],i,j,l,d,e,links={},keys={},w},
  If[!VectorQ[m,Function[x,realQ[x] && x > 0]] || n == 0 || !MatrixQ[q,realQ] ||
    Length[q] != n || Length[First[q]] == 0 || !ListQ[bonds], Return[$Failed]];
  Catch[
    Do[
      If[!ListQ[e] || Length[e] != 3, Throw[$Failed]];
      {i,j,l} = e;
      If[!IntegerQ[i] || !IntegerQ[j] || i == j || Min[i,j] < 1 || Max[i,j] > n ||
        !realQ[l] || l <= 0 || MemberQ[keys,Sort[{i,j}]], Throw[$Failed]];
      AppendTo[keys,Sort[{i,j}]];
      d = N[(q[[i]] - q[[j]])/l];
      If[Abs[d.d - 1] > 10^-10, Throw[$Failed]];
      w = {m[[j]],m[[i]]}/Max[m[[i]],m[[j]]];
      AppendTo[links,{i,j,N[l],d,N[w/Total[w]]}],
      {e,bonds}];
    links
  ]
];

project[state_,links_,velocity_,checkOnly_:False] := Module[
  {x=N[state],i,j,l,d,w,r,along,err,scale,delta,done,e},
  Catch[
    Do[
      done = True;
      Do[
        {i,j,l,d,w} = e;
        r = (x[[i]] - x[[j]])/If[velocity,1,l];
        along = r.d;
        If[!velocity && along <= 10^-12, Throw[$Failed]];
        err = If[velocity,-along,1-r.r];
        scale = If[velocity,Max[1,Max[Abs[r]]],1];
        If[Abs[err] > If[checkOnly,10^-10,10^-12] scale,
          If[checkOnly,Throw[$Failed]];
          done = False;
          delta = If[velocity,err/(d.d),l err/(2 along)] d;
          x[[i]] = x[[i]] + w[[1]] delta;
          x[[j]] = x[[j]] - w[[2]] delta;
        ],
        {e,links}];
      If[done,Throw[x]],
      {128}];
    $Failed
  ]
];

Shake[m_,q_,trial_,bonds_] := Module[{links=prepare[m,q,bonds]},
  If[links === $Failed || !sameQ[q,trial],$Failed,project[trial,links,False]]
];
Rattle[m_,q_,v_,h_,force_,bonds_] := Module[{links=prepare[m,q,bonds],f,mid,trial,x,u},
  If[links === $Failed || !sameQ[q,v] || !realQ[h],Return[$Failed]];
  If[project[v,links,True,True] === $Failed, Return[$Failed]];
  If[h == 0, Return[<|"q"->q,"v"->v|>]];
  f = force[q]; If[!sameQ[q,f],Return[$Failed]];
  mid = N[v + h MapThread[Divide,{f,m}]/2];
  trial = q+h mid;
  x = project[trial,links,False];
  If[x === $Failed,Return[$Failed]];
  mid = mid+(x-trial)/h;
  f = force[x]; If[!sameQ[q,f],Return[$Failed]];
  links = prepare[m,x,bonds];
  If[links === $Failed,Return[$Failed]];
  u = project[mid+h MapThread[Divide,{f,m}]/2,links,True];
  If[sameQ[q,u],<|"q"->x,"v"->u|>,$Failed]
];
End[];
EndPackage[];
