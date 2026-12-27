methods <- list(
  "L-BFGS 5" = list(method = "L-BFGS"),
  BFGS = list(method = "BFGS"),
  SR1 = list(method = "SR1"),
  Newton = list(method = "NEWTON"),
  TN = list(method = "TN"),
  "TN + L-BFGS" = list(method = "TN", preconditioner = "L-BFGS"),
  SD = list(method = "SD"),
  AdGD = list(method = "SD", line_search = "adgd", step0 = 1e-6)
)
memory <- c(1, 5, 11, 20)
for (m in memory) {
  if (m != 5) {
    methods[[paste("L-BFGS", m)]] <- list(method = "L-BFGS", memory = m)
  }
  methods[[paste("L-BFGS", m, "HZ")]] <- list(
    method = "L-BFGS",
    memory = m,
    step0 = "hz",
    step_next_init = "hz"
  )
}
for (rule in c("BB1", "BB2", "BB-alt")) {
  for (w in c(1, 10)) {
    key <- paste0(rule, if (w == 10) " GLL" else "")
    methods[[key]] <- list(
      method = "SD",
      line_search = "backtracking",
      step0 = "hz",
      step_next_init = rule,
      step_down = .5,
      nonmonotone_window = w
    )
  }
}

updates <- c(
  "FR",
  "CD",
  "DY",
  "HS",
  "HS+",
  "PR",
  "PR+",
  "LS",
  "HZ",
  "HZ+",
  "HZ2013",
  "PRFR"
)
searches <- c(MT = "More-Thuente", HZ = "Hager-Zhang")
for (update in updates) {
  for (tag in names(searches)) {
    for (pc in c(FALSE, TRUE)) {
      if (update == "HZ2013" && pc) {
        next
      }
      key <- paste0("CG ", update, " ", tag, if (pc) " + L-BFGS" else "")
      methods[[key]] <- list(
        method = "CG",
        cg_update = update,
        line_search = searches[[tag]],
        preconditioner = if (pc) "L-BFGS" else NULL
      )
    }
  }
}
add <- function(name, method, search, ...) {
  methods[[paste(name, search, sep = " / ")]] <<- list(
    method = method,
    line_search = search,
    ...
  )
}
for (search in c("Hager-Zhang", "Rasmussen", "Schmidt")) {
  add("SD", "SD", search)
  for (m in memory) {
    add(paste("L-BFGS", m), "L-BFGS", search, memory = m)
  }
  for (name in c("BFGS", "SR1", "Newton", "TN")) {
    add(name, name, search)
  }
  add("TN + L-BFGS", "TN", search, preconditioner = "L-BFGS")
}
for (search in c("More-Thuente", "Hager-Zhang", "Schmidt")) {
  for (name in c("BFGS", "SR1")) {
    add(paste(name, "unscaled"), name, search, scale_hess = FALSE)
  }
}
add("SD", "SD", "Backtracking")
add("TN previous", "TN", "More-Thuente", tn_init = "previous")
add(
  "TN previous strong",
  "TN",
  "More-Thuente",
  tn_init = "previous",
  tn_exit = "strong"
)
family <- unname(vapply(
  methods,
  function(x) {
    switch(
      toupper(x$method),
      SD = "Gradient descent",
      BFGS = ,
      SR1 = "BFGS / SR1",
      NEWTON = ,
      TN = "Newton / TN",
      CG = "CG",
      "L-BFGS" = "L-BFGS"
    )
  },
  character(1)
))
stopifnot(length(methods) == 106, length(unique(family)) == 5)
