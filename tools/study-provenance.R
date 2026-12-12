# Save the environment alongside the output of a successful generation.
write_provenance <- function(id, generator, packages, seed) {
  dependencies <- vapply(
    packages,
    function(package) {
      desc <- utils::packageDescription(package)
      sha <- desc[["RemoteSha"]]
      if (is.null(sha)) {
        sha <- desc[["GithubSHA1"]]
      }
      if (is.null(sha)) {
        sha <- "(Git revision unrecorded)"
      }
      paste(c(package, desc[["Version"]], sha), collapse = " ")
    },
    character(1)
  )

  lines <- c(
    paste("Generated (UTC)", format(Sys.time(), tz = "UTC", usetz = TRUE)),
    paste("Generator", generator),
    paste("Generator MD5", unname(tools::md5sum(generator))),
    paste("Seed", seed),
    dependencies,
    "",
    capture.output(utils::sessionInfo())
  )
  if (nzchar(Sys.which("git"))) {
    head <- suppressWarnings(system2(
      "git",
      c("rev-parse", "HEAD"),
      stdout = TRUE,
      stderr = FALSE
    ))
    if (length(head) == 1L && is.null(attr(head, "status"))) {
      status <- system2(
        "git",
        c("status", "--porcelain", "--", generator, "tools/study-provenance.R"),
        stdout = TRUE
      )
      revision <- paste("Checkout", head)
      if (length(status)) {
        revision <- paste(revision, "(local generator changes)")
      }
      lines <- c(revision, lines)
    }
  }
  writeLines(lines, file.path("study", paste0(id, "-provenance.txt")))
}
