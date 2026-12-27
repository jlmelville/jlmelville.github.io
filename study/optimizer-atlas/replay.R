# Optional benchmark replay. Run from this directory with the versions in README.md.
library(mize)
library(funconstrain)
source(system.file(
  "examples",
  "mize-harness.R",
  package = "funconstrain",
  mustWork = TRUE
))
source("settings.R")
catalog <- read.csv("problems.csv")
request <- commandArgs(trailingOnly = TRUE)
if (identical(request, "all")) {
  request <- catalog$id
}
if (!length(request) || !all(request %in% catalog$id)) {
  stop("Supply one or more problem IDs, or 'all'.")
}
catalog <- catalog[catalog$id %in% request, ]
problems <- setNames(lapply(catalog$id, funconstrain_problem), catalog$id)
stopifnot(all(lengths(lapply(problems, function(p) p$x0)) == catalog$n))

run <- function(setting, problem) {
  p <- problems[[problem]]
  # Repeat only a budget exit from the original start with the longer limit.
  for (limit in c(1000, 5000)) {
    callbacks <- count_mize_callbacks(as_mize_fg(p))
    control <- list(
      par = p$x0,
      fg = callbacks$fg,
      max_iter = limit,
      abs_tol = NULL,
      rel_tol = NULL,
      step_tol = NULL,
      ginf_tol = 1e-6,
      store_progress = TRUE
    )
    fit <- do.call(mize::mize, c(control, methods[[setting]]))
    if (fit$terminate$what != "max_iter") break
  }
  calls <- callbacks$counts()
  stopifnot(
    fit$nf == calls["fn"] + calls["fg"],
    fit$ng == calls["gr"] + calls["fg"],
    fit$nh == calls["hs"],
    fit$nhvp == calls["hvp"],
    fit$best_criterion == "gr"
  )
  data.frame(
    setting = setting,
    problem = problem,
    source_budget = limit,
    stop = fit$terminate$what,
    attempts = fit$iter,
    f = fit$nf,
    g = fit$ng,
    H = fit$nh,
    Hv = fit$nhvp,
    joint = calls[["fg"]],
    selected = fit$best_iter,
    returned_f = p$fn(fit$par),
    returned_ginf = max(abs(p$gr(fit$par)))
  )
}

rows <- lapply(names(methods), function(setting) {
  do.call(rbind, lapply(names(problems), function(id) run(setting, id)))
})
write.table(do.call(rbind, rows), sep = ",", quote = FALSE, row.names = FALSE)
