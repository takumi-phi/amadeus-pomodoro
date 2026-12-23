// 裏に回ったタブでは setInterval が最長1分に1回まで間引かれる。Worker の中では間引かれないので、ここから拍を送る
setInterval(() => postMessage(0), 1000);
