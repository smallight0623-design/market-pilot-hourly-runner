// Business completion, independent of process exit and redacted log formatting.
export function hourlyHealthIssues(s){
 const issues=[];
 if(s?.status!=='completed'&&s?.status!=='paused')issues.push('business_not_completed');
 if((s?.missing??0)>0)issues.push('pending_processing');
 if((s?.sourceErrors??0)>0||s?.firstFailure)issues.push('source_or_processing_failure');
 if(s?.status!=='paused'&&s?.finalization?.status!=='confirmed')issues.push('finalization_unconfirmed');
 if(s?.gifts&&(/failed|incomplete|unknown|review|partial|deferred|unavailable/.test(s.gifts.status??'')||(s.gifts.review??0)>0))issues.push('gift_processing_incomplete');
 return issues;
}
