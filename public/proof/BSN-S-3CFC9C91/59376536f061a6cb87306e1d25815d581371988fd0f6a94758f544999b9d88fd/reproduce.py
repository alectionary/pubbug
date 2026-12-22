source("../DESeq2/R/fitNbinomGLMs.R")

counts <- function(object, normalized = FALSE) {
  if (!normalized) object$counts else t(t(object$counts) / object$sf)
}

m <- 12
batch <- factor(rep(c("B1", "B2"), times = 6))
condition <- factor(rep(c("A", "B"), each = 6))
mm_full <- model.matrix(~ batch + condition)

cnts <- matrix(0L, nrow = 3, ncol = m)
rownames(cnts) <- c("gene_deflate_a01", "gene_inflate_a01", "gene_deflate_a10")
cnts[1, 8] <- 100L
cnts[2, c(2, 9, 11)] <- c(1L, 1000L, 1200L)
cnts[3, 8] <- 100L

alpha_hat <- c(0.1, 0.1, 1.0)
sf <- rep(1.0, m)
nf <- matrix(1.0, nrow = nrow(cnts), ncol = m)
lambda <- rep(1e-6, ncol(mm_full))
obj <- list(counts = cnts, sf = sf)

qrx <- qr(mm_full)
y_init <- t(log(counts(obj, normalized = TRUE) + 0.1))
beta_mat <- t(solve(qr.R(qrx), t(qr.Q(qrx)) %*% y_init))

res_full <- fitNbinomGLMsOptim(
  object = obj, modelMatrix = mm_full, lambda = lambda,
  rowsForOptim = seq_len(nrow(cnts)), rowStable = rep(FALSE, nrow(cnts)),
  normalizationFactors = nf, alpha_hat = alpha_hat,
  weights = matrix(1, nrow = nrow(cnts), ncol = m), useWeights = FALSE,
  betaMatrix = matrix(0, nrow = nrow(cnts), ncol = ncol(mm_full)),
  betaSE = matrix(0, nrow = nrow(cnts), ncol = ncol(mm_full)),
  betaConv = rep(FALSE, nrow(cnts)), beta_mat = beta_mat,
  mu = matrix(1, nrow = nrow(cnts), ncol = m), logLike = rep(0, nrow(cnts)), minmu = 0.5
)

mu_red1 <- matrix(rowMeans(cnts), nrow = nrow(cnts), ncol = m)
ll_red1 <- rowSums(dnbinom(cnts, mu = mu_red1, size = 1 / alpha_hat, log = TRUE))
ll_full_exact <- rowSums(dnbinom(cnts, mu = res_full$mu, size = 1 / alpha_hat, log = TRUE))

cat("=== Sub-flaw 2a: fitNbinomGLMsOptim clobbers mu_row with minmu before dnbinom() ===\n")
for (i in seq_len(nrow(cnts))) {
  lrt_bug <- 2 * (res_full$logLike[i] - ll_red1[i])
  lrt_exact <- 2 * (ll_full_exact[i] - ll_red1[i])
  p_bug <- pchisq(lrt_bug, df = 2, lower.tail = FALSE)
  p_exact <- pchisq(lrt_exact, df = 2, lower.tail = FALSE)
  cat(sprintf("%s (alpha=%.1f, n_clamped=%d/%d, betaConv=%s):\n",
      rownames(cnts)[i], alpha_hat[i], sum(res_full$mu[i, ] < 0.5), m, res_full$betaConv[i]))
  cat(sprintf("  DESeq2 logLike=%.4f -> LRT=%+.4f, p=%.4e\n", res_full$logLike[i], lrt_bug, p_bug))
  cat(sprintf("  Exact  logLike=%.4f -> LRT=%+.4f, p=%.4e  (LRT error=%+.4f, p_ratio=%.2fx)\n",
      ll_full_exact[i], lrt_exact, p_exact, lrt_bug - lrt_exact, p_bug / p_exact))
}

cat("\n=== Sub-flaw 2b: True hat_diagonals at optim mu (never updated by fitNbinomGLMsOptim) ===\n")
ridge <- diag(lambda / log(2)^2)
for (i in seq_len(nrow(cnts))) {
  mu_c <- pmax(res_full$mu[i, ], 0.5)
  w_vec <- 1 / (1 / mu_c + alpha_hat[i])
  xw <- mm_full * sqrt(w_vec)
  H_true <- diag(xw %*% solve(t(mm_full) %*% (mm_full * w_vec) + ridge) %*% t(xw))
  cat(sprintf("%s true H: H[1]=%.4f, H[8]=%.4f, H[9]=%.4f\n",
      rownames(cnts)[i], H_true[1], H_true[8], H_true[9]))
}
