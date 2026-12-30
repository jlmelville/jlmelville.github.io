# Refit both views. Python supplies a temporary directory for the results.
library(uwot)
source("settings.R")
args <- commandArgs(trailingOnly = TRUE)
out <- args[[1]]
tolerance <- as.numeric(args[[2]])
runs <- read.csv("runs.csv")
optimizers <- read.csv("optimizers.csv")
problems <- read.csv("problems.csv")
m <- nrow(optimizers)
p <- nrow(problems)
stopifnot(
  identical(optimizers$id, names(methods)),
  !anyDuplicated(problems$id),
  identical(runs$setting, rep(optimizers$id, each = p)),
  identical(runs$problem, rep(problems$id, m))
)

# Each feature is a settings-by-problems matrix, with a column per test.
features <- list(
  f = log10(runs$f),
  g = log10(runs$g),
  H = log10(1 + runs$H),
  Hv = log10(1 + runs$Hv),
  returned_ginf = pmin(3, log10(pmax(1, runs$returned_ginf / tolerance)))
)
stopifnot(all(is.finite(unlist(features))))
center <- function(x) sweep(x, 2, colMeans(x))
align <- function(x, ref) {
  x <- center(x)
  sv <- svd(crossprod(x, center(ref)))
  x %*% tcrossprod(sv$u, sv$v) * sqrt(sum(ref^2) / sum(x^2))
}

# Supply exact nearest neighbors. Put self first even in a tie.
project <- function(x, initial) {
  distances <- as.matrix(dist(x))
  n <- nrow(x)
  k <- 10L
  i <- t(vapply(
    seq_len(n),
    function(j) {
      order(distances[j, ], seq_len(n) != j)[seq_len(k)]
    },
    integer(k)
  ))
  graph <- list(idx = i, dist = matrix(distances[cbind(c(row(i)), c(i))], n))
  umap(
    x,
    nn_method = graph,
    n_neighbors = k,
    init = initial,
    init_sdev = NULL,
    min_dist = .1,
    n_epochs = 150L,
    learning_rate = .02,
    n_threads = 1L,
    n_sgd_threads = 1L,
    seed = 42
  )
}

profiles <- function(by_problem) {
  # Every problem counts equally in the optimizer map. On the problem
  # map, divide each family's weight equally among its settings.
  w <- if (by_problem) 1 / as.numeric(table(family)[family]) else rep(1, p)
  blocks <- lapply(features, function(values) {
    a <- matrix(values, nrow = m, byrow = TRUE)
    sweep(center(if (by_problem) t(a) else a), 2, sqrt(w), "*")
  })
  x <- do.call(cbind, unname(blocks))
  # The comparisons use the same weighted coordinates as both fits.
  view <- if (by_problem) "problem" else "optimizer"
  write.table(
    x,
    file.path(out, paste0(view, "-features.csv")),
    sep = ",",
    row.names = FALSE,
    col.names = rep(names(features), each = length(w))
  )
  x
}

layout <- function(catalog, by_problem = FALSE) {
  x <- profiles(by_problem)
  eig <- eigen(tcrossprod(x), symmetric = TRUE)
  scores <- sweep(eig$vectors[, 1:2], 2, sqrt(eig$values[1:2]), "*")
  pc <- align(scores, as.matrix(catalog[c("pca_x", "pca_y")]))
  initial <- as.matrix(catalog[c("umap_x", "umap_y")])
  um <- align(project(x, initial), initial)
  data.frame(
    id = catalog$id,
    px = pc[, 1],
    py = pc[, 2],
    ux = um[, 1],
    uy = um[, 2]
  )
}

# Spell out defaults from the benchmark version of mize for the Details panel.
describe <- function(setting) {
  if (setting$method == "L-BFGS" && is.null(setting$memory)) {
    setting$memory <- 5
  }
  if (is.null(setting$line_search)) {
    setting$line_search <- "More-Thuente"
  }
  if (is.null(setting$preconditioner)) {
    setting$preconditioner <- NULL
  }
  paste(deparse(setting, width.cutoff = 500), collapse = " ")
}
opt <- layout(optimizers)
opt$family <- family
opt$code <- vapply(methods, describe, character(1))
write.csv(opt, file.path(out, "optimizer.csv"), row.names = FALSE)
write.csv(
  layout(problems, TRUE),
  file.path(out, "problem.csv"),
  row.names = FALSE
)
