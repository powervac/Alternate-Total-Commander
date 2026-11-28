'use strict';
// The messages about the progress of a job go to the window at most every 80 ms. An update that comes sooner is not thrown away:
// it is sent when the 80 ms are over, with the numbers of that moment. (It was thrown away before: with small files only the first
// piece of a file was ever shown, because the rest came at once and then the program waited for the server - the bar of the current
// file stood at 5-15 % all the time.)

/** send() reads the current numbers itself. Returns tick(force): force = send now (the end of a job, pause). */
function throttle(send, ms = 80) {
  let last = 0;
  let timer = null;
  const now = () => {
    clearTimeout(timer);
    timer = null;
    last = Date.now();
    send();
  };
  return (force) => {
    const wait = last + ms - Date.now();
    if (force || wait <= 0) now();
    else if (!timer) timer = setTimeout(now, wait);
  };
}

module.exports = { throttle };
