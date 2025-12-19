/**
 * Party Parrot ASCII Animation
 * Classic 10-frame party parrot animation with ANSI colors
 */

// ANSI color codes
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const GREEN = "\x1b[32m";
const CYAN = "\x1b[36m";
const BLUE = "\x1b[34m";
const MAGENTA = "\x1b[35m";
const RESET = "\x1b[0m";

// Party parrot frames (simplified ASCII art)
export const PARROT_FRAMES = [
  // Frame 1 - Red
  `${RED}
            .ccccccc.
         .cccccccccccc.                       .
        .ccccccccccccc.                  .cccccc.
       .ccccccc.ccccc.               .cccccccccc.
       cccccc.  .cccc.             .ccccccccccc.
       cccccc   ccccc    ccc.    .cccc.   ccccc.
       .ccccc  .ccc.  .ccccccccc cccc    ccccc.
        cccccc   ..cccccccccc.  cccccc.ccccc.
      .ccccccccccccccccccc.      cccccccccc.
     .cccccccccccccccccc          .cccccc.
    .ccccccc.  .cccccccc           ccccc.
   .cccccc   .ccccccccc       c.  ccccc.
   cccccc   .cccccccccc.   .ccc   ccc.
   cccccc  .cccccccc.ccc  .cc.   ...
   .ccc.  .ccc  cccc cc.
   ...    ccc   ccc.  .
          cc.   ccc
         .c     cc.
        .c     c.
        c     .${RESET}
`,
  // Frame 2 - Orange/Yellow
  `${YELLOW}
           .ccccccc.
         .cccccccccccc.                      .c
        .cccccccccccc.                   .cccccc.
       .ccccccc.ccccc.               .cccccccccc.
       cccccc.  .cccc.              ccccccccccc.
       cccccc   ccccc   cccc.    .cccc.  .cccc.
       .ccccc  .ccc.  cccccccc. .ccc.    ccccc.
        cccccc   ..ccccccccc.   ccccc..ccccc.
      .ccccccccccccccccccc.      .ccccccccc.
     .cccccccccccccccccc          .ccccc.
    .ccccccc.  .cccccccc           ccccc.
   .cccccc   .ccccccccc        c   cccc.
   cccccc   .cccccccccc.    .ccc  ccc.
   cccccc  .cccccccc.ccc   .cc.  ...
   .ccc.  .ccc  cccc cc.
   ...    ccc   ccc.  .
          cc.   ccc
         .c     cc.
         c     c.
        c     .${RESET}
`,
  // Frame 3 - Yellow
  `${YELLOW}
           .ccccc.
         .ccccccccccc.                       .c
        .cccccccccccc.                   .ccccc.
       .ccccccc.ccccc.                ccccccccc.
       cccccc.  .cccc.              ccccccccc.
       cccccc   ccccc   cccc.    .ccc.   .cccc.
       .ccccc  .ccc.  .cccccccc  cc.    .cccc.
        cccccc   ..cccccccccc.  ccccc. cccc.
      .ccccccccccccccccccc.       ccccccc.
     .cccccccccccccccccc          .ccccc.
    .ccccccc.  .cccccccc.          cccc.
   .cccccc   .ccccccccccc.      c  cccc.
   cccccc   .cccccccccccc.   .ccc ccc.
   ccccc   .ccccccccc.ccc   .cc. ...
   .ccc.  .ccc  cccc  cc.
   ...    ccc   ccc.  .
          cc.   ccc
         .c     cc.
        .c      c.
        c      .${RESET}
`,
  // Frame 4 - Green
  `${GREEN}
          .ccccc.
        .ccccccccccc.                        .c
       .cccccccccccc.                    .ccccc.
       ccccccc.ccccc.                 cccccccc.
      .ccccc.  .cccc.               ccccccccc.
      cccccc   ccccc   ccccc.    .ccc.   cccc.
      .ccccc  .ccc.  .ccccccccc .cc     .ccc.
       cccccc   ..ccccccccccc.  cccc. .cccc.
     .ccccccccccccccccccc.       .cccccc.
    .cccccccccccccccccc           .cccc.
   .ccccccc.  .cccccccc.          .cccc.
   .cccccc   .ccccccccccc.     c  .ccc.
   cccccc   .ccccccccccccc.  .ccc ccc.
   ccccc   .ccccccccc.ccc.  .cc. ...
   .ccc.  .ccc  cccc  cc.
   ...    ccc   ccc.  .
          cc.   ccc
         .c     cc.
        .c      c.
        c      .${RESET}
`,
  // Frame 5 - Cyan
  `${CYAN}
         .ccccc.
        ccccccccccc.                         .c
       ccccccccccccc.                    .cccc.
      .ccccccc.ccccc.                  ccccccc.
      cccccc.  .cccc.                ccccccccc.
      cccccc   ccccc    ccccc.    .ccc.   ccc.
      .ccccc  .ccc.   ccccccccc. cc.     .ccc.
       cccccc   ..cccccccccccc. cccc.  .ccc.
     .ccccccccccccccccccc.        cccccc.
    .ccccccccccccccccc.           .cccc.
   .ccccccc.  .ccccccccc          .ccc.
   .cccccc   .ccccccccccc.     c  .ccc.
   cccccc   .cccccccccccccc  ccc .cc.
   ccccc   .ccccccccc.cccc. .cc ...
   .ccc.  .ccc  cccc  cc.
   ...    ccc   ccc.  .
          cc.   ccc
         .c     cc.
         c      c.
        c      .${RESET}
`,
  // Frame 6 - Blue
  `${BLUE}
        .ccccc.
       ccccccccccc.                          .c
      ccccccccccccc.                     .cccc.
      ccccccc.ccccc.                  .cccccc.
     .ccccc.  .cccc.                cccccccc.
     cccccc   ccccc     cccc.    .ccc.   ccc.
     .ccccc  .ccc.   .ccccccccc cc.     .cc.
      cccccc   ..ccccccccccccc cccc.  .ccc.
    .ccccccccccccccccccc.        .ccccc.
   .ccccccccccccccccc.            .ccc.
   ccccccc.  .ccccccccc           .ccc.
  .cccccc   .ccccccccccc.      c  .cc.
  cccccc   .ccccccccccccc.  .ccc .cc.
  ccccc   .ccccccccc.cccc. .cc. ...
  .ccc.  .ccc  cccc  cc.
  ...    ccc   ccc.  .
         cc.   ccc
         c     cc.
        c      c.
       c      .${RESET}
`,
  // Frame 7 - Magenta
  `${MAGENTA}
       .ccccc.
      ccccccccccc.                           .c
     .cccccccccccc.                       cccc.
     ccccccc.ccccc.                   .ccccc.
     ccccc.  .cccc.                 ccccccc.
    .ccccc   ccccc     ccccc.    .ccc.   cc.
    cccccc  .ccc.    ccccccccc. cc.     .cc.
    .ccccc    ..cccccccccccccc.cccc.  .cc.
   .ccccccccccccccccccc.         ccccc.
  .ccccccccccccccccc.            .ccc.
  ccccccc.  .ccccccccc           .cc.
 .cccccc   .cccccccccccc.     c  .cc.
 cccccc   .cccccccccccccc.  ccc .cc.
 ccccc   .ccccccccc.ccccc .cc. ...
 .ccc.  .ccc  cccc  ccc
 ...    ccc   ccc.  .
        cc.   ccc
        c     cc.
       c      c.
      c      .${RESET}
`,
  // Frame 8 - Red again
  `${RED}
      .ccccc.
     ccccccccccc.                             c
    .cccccccccccc.                        .ccc.
    ccccccc.ccccc.                    .ccccc.
    ccccc.  .cccc.                  ccccccc.
   .ccccc   ccccc      ccccc.    cccc.   cc.
   cccccc  .ccc.     cccccccc. .cc.     .c.
   .ccccc    ..ccccccccccccccc ccc.   .cc.
  .ccccccccccccccccccc.         .cccc.
 .ccccccccccccccccc.             .cc.
 ccccccc.  .ccccccccc            .cc.
.cccccc   .ccccccccccc.       c  .c.
cccccc   .cccccccccccccc.   ccc .c.
ccccc   .ccccccccc.ccccc  .cc. ..
.ccc.  .ccc  cccc  ccc.
...    ccc   ccc.  .
       cc.   ccc
       c     cc.
      c      c.
     c      .${RESET}
`,
  // Frame 9 - Yellow
  `${YELLOW}
     .ccccc.
    ccccccccccc.                              c
   .cccccccccccc.                         .cc.
   ccccccc.ccccc.                     .ccccc.
   ccccc.  .cccc.                   ccccccc.
  .ccccc   ccccc       ccccc.    .ccc.   cc.
  cccccc  .ccc.      cccccccc. .cc.      c.
  .ccccc    ..cccccccccccccccc cc.    .cc.
 .ccccccccccccccccccc.          .cccc.
.ccccccccccccccccc.              .cc.
ccccccc.  .cccccccc.             .c.
cccccc   .ccccccccccc.        c  .c.
ccccc   .ccccccccccccc.    .ccc .c.
ccccc  .ccccccccc.ccccc  .ccc. ..
.ccc.  ccc   cccc  ccc.
...   .cc   ccc.  .
      cc.   ccc
      c     cc.
     c      c.
    c      .${RESET}
`,
  // Frame 10 - Green
  `${GREEN}
    .ccccc.
   ccccccccccc.                               c
   cccccccccccc.                          .cc.
  .ccccccc.ccccc.                      ccccc.
  ccccc.   .cccc.                   .ccccc.
  ccccc   .ccccc        cccc.    .ccc.   c.
 .ccccc   ccc.       cccccccc. .cc.     c.
 cccccc    ..ccccccccccccccccc c.    .cc.
 ccccccccccccccccccc.           .ccc.
.cccccccccccccccc.               .c.
ccccccc.  .cccccccc.             .c.
cccccc   .cccccccccc.         c  ..
ccccc   .cccccccccccc.     .ccc .c
ccccc  .ccccccccc.ccccc  .ccc. ..
.ccc.  ccc   cccc  ccc.
...   .cc   ccc.  .
      cc.   ccc
      c     cc.
     c      c.
    c      .${RESET}
`,
];

export default PARROT_FRAMES;
