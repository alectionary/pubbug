args <- commandArgs(trailingOnly=TRUE)
a <- readRDS(file.path(args[1],"ArelBundock.rds"))
m <- readRDS(file.path(args[1],"MetaLab.rds"))
w <- read.table(file.path(args[1],"writing.txt"), header=TRUE, stringsAsFactors=FALSE)
stopifnot(nrow(a)==16649, nrow(m)==2967, nrow(w)==48, all(a$std.error>0), all(m$se>0))
out <- function(file,group,title,collection,study,doi,detail,b,se,z,locator) {
  stopifnot(all(is.finite(b)),all(is.finite(se)),all(abs(b/se-z)<1e-8))
  write.csv(data.frame(group,title,collection,study,doi,detail,b,se,z,locator),file=file.path(args[1],file),row.names=FALSE,na="")
}
out("politics.csv",a$question_id,a$topic_detailed,a$doi_collection,a$study_id,a$doi_study,
    trimws(paste(ifelse(is.na(a$study_year),"",a$study_year),a$iv,a$dv)),a$estimate,a$std.error,a$z,seq_len(nrow(a)))
out("language.csv",m$metaid,m$metalab_dataset,m$doi_meta,m$studyid,m$doi_study,
    paste("Experiment",ifelse(is.na(m$expt_num),"unspecified",m$expt_num),ifelse(is.na(m$dependent_measure),"",m$dependent_measure),m$es_method),
    m$b,m$se,m$z,m$estimate_id)
y <- round((1-3/(4*w$ni-9))*w$di,2)
se <- sqrt(round((8+y^2)/(2*w$ni),3))
out("writing.csv","writing","Writing and academic achievement","10.3102/00346543074001029",paste(w$author,w$year),"",
    paste0(w$subject,", n = ",w$ni),y,se,y/se,w$id)
raw <- m[m$es_method %in% c("group_means_two","group_means_one"),]
write.csv(raw[,c("estimate_id","n_1","x_1","x_2","SD_1","SD_2","corr","imputed_corr","es_method")],
          file.path(args[1],"means.csv"),row.names=FALSE,na="")
