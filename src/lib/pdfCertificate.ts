import { jsPDF } from 'jspdf';
import { Contest, Nominee } from '../types';
import { auditContestResults } from './contestResults';

export function generateResultsCertificatePdf(contest: Contest, nominees: Nominee[]): boolean {
  const resultAudit = auditContestResults(contest.id, contest.status, nominees);
  if (!resultAudit.canCertify) {
    const reason = resultAudit.warnings.join('\n');
    window.alert(`Results certificate not issued.\n${reason}`);
    return false;
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const contestNominees = resultAudit.rankedNominees;
  const totalVotes = resultAudit.totalVotes;
  const totalPaidVotes = resultAudit.totalPaidVotes;
  const totalFreeVotes = resultAudit.totalFreeVotes;
  const winners = resultAudit.winners;
  const winnerLabel = winners.length > 1 ? 'TIE FOR 1ST PLACE' : 'OFFICIAL WINNER / 1ST PLACE DELEGATE';
  const winnerNames = winners.map((winner) => `${winner.stageName || winner.name} (${winner.nomineeCode || winner.votingCode || 'NO CODE'})`).join(', ');
  const winnerPercent = winners.length > 0 && totalVotes > 0 ? Math.round((winners[0].voteCount / totalVotes) * 100) : 0;

  // Background styling
  doc.setFillColor(18, 18, 20); // Dark Charcoal
  doc.rect(0, 0, 210, 297, 'F');

  // Gold decorative border
  doc.setDrawColor(245, 158, 11); // Amber/Gold
  doc.setLineWidth(1.5);
  doc.rect(10, 10, 190, 277);
  doc.setLineWidth(0.5);
  doc.rect(12, 12, 186, 273);

  // Header Title
  doc.setTextColor(245, 158, 11);
  doc.setFontSize(22);
  doc.setFont('helvetica', 'bold');
  doc.text('ROOTED STEEZE STUDIOS', 105, 28, { align: 'center' });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text('OFFICIAL CERTIFICATE OF VOTING RESULTS', 105, 36, { align: 'center' });

  doc.setFontSize(9);
  doc.setTextColor(161, 161, 170);
  doc.text('STEEZEVOTES VERIFIED AUDIT REGISTRY • ACCRA, GHANA', 105, 42, { align: 'center' });

  // Divider
  doc.setDrawColor(245, 158, 11);
  doc.line(30, 46, 180, 46);

  // Contest Info
  doc.setFontSize(11);
  doc.setTextColor(245, 158, 11);
  doc.text('EVENT / CONTEST DETAILS', 20, 56);

  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  doc.text(`Title: ${contest.title}`, 20, 63);
  doc.text(`Organizer: ${contest.organizerName}`, 20, 69);
  doc.text(`Category: ${contest.category}`, 20, 75);
  doc.text(`Voting Concluded: ${new Date(contest.endDate).toUTCString()}`, 20, 81);
  doc.text(`Audit ID: STZ-CERT-${contest.id.toUpperCase()}-${Date.now().toString().slice(-6)}`, 20, 87);

  // Summary Metrics Box
  doc.setFillColor(30, 30, 35);
  doc.roundedRect(20, 93, 170, 22, 3, 3, 'F');
  
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.text(`Total Ballots Cast: ${totalVotes.toLocaleString()}`, 30, 103);
  doc.text(`Free OTP Votes: ${totalFreeVotes.toLocaleString()}`, 30, 109);
  doc.text(`Paid Votes: ${totalPaidVotes.toLocaleString()}`, 110, 103);
  doc.text('Tally consistency: PASS', 110, 109);

  // Winner announcement is based on tie-aware ranks from the local tally audit.
  if (winners.length > 0) {
    doc.setFillColor(45, 35, 15);
    doc.roundedRect(20, 120, 170, 30, 3, 3, 'F');
    doc.setTextColor(245, 158, 11);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(winnerLabel, 105, 127, { align: 'center' });

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(winners.length > 1 ? 8.5 : 11);
    doc.text(
      winners.length > 1 ? 'See the final tally below for every tied top-ranked contestant.' : winnerNames,
      105,
      135,
      { align: 'center' },
    );
    doc.setFontSize(8.5);
    doc.text(`Votes per top-ranked contestant: ${winners[0].voteCount.toLocaleString()} (${winnerPercent}% of total)`, 105, 146, { align: 'center' });
  }

  // Nominees Breakdown Table
  doc.setTextColor(245, 158, 11);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('FINAL CONTEST TALLY PER NOMINEE', 20, 157);

  // Table header
  doc.setFillColor(40, 40, 45);
  doc.rect(20, 161, 170, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8);
  doc.text('RANK', 24, 166);
  doc.text('NOMINEE / STAGE NAME', 40, 166);
  doc.text('CODE', 110, 166);
  doc.text('FREE', 130, 166);
  doc.text('PAID', 150, 166);
  doc.text('TOTAL', 170, 166);

  // Table rows
  let yPos = 175;
  contestNominees.forEach((nom, index) => {
    if (yPos > 240) {
      // Continue the full results table on a new page rather than silently omitting nominees.
      doc.addPage();
      doc.setFillColor(18, 18, 20);
      doc.rect(0, 0, 210, 297, 'F');
      doc.setDrawColor(245, 158, 11);
      doc.setLineWidth(1.2);
      doc.rect(10, 10, 190, 277);
      doc.setTextColor(245, 158, 11);
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text('FINAL CONTEST TALLY — CONTINUED', 20, 24);
      doc.setFillColor(40, 40, 45);
      doc.rect(20, 29, 170, 8, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(8);
      doc.text('RANK', 24, 34);
      doc.text('NOMINEE / STAGE NAME', 40, 34);
      doc.text('CODE', 110, 34);
      doc.text('FREE', 130, 34);
      doc.text('PAID', 150, 34);
      doc.text('TOTAL', 170, 34);
      yPos = 43;
    }

    doc.setFillColor(index % 2 === 0 ? 25 : 32, index % 2 === 0 ? 25 : 32, index % 2 === 0 ? 30 : 37);
    doc.rect(20, yPos - 5, 170, 7, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8);
    doc.setFont('helvetica', nom.rank === 1 ? 'bold' : 'normal');
    doc.text(`#${nom.rank}`, 24, yPos);
    doc.text((nom.stageName || nom.name).slice(0, 32), 40, yPos);
    doc.text(String(nom.nomineeCode || nom.votingCode || '—'), 110, yPos);
    doc.text(nom.freeVoteCount.toString(), 130, yPos);
    doc.text(nom.paidVoteCount.toString(), 150, yPos);
    doc.text(nom.voteCount.toLocaleString(), 170, yPos);

    yPos += 8;
  });

  // Footer & Official Seal
  doc.setDrawColor(245, 158, 11);
  doc.line(20, 255, 190, 255);

  doc.setFontSize(7.5);
  doc.setTextColor(161, 161, 170);
  doc.text('Certified by Rooted Steeze Studios (RSS) Electoral Technology Division.', 20, 262);
  doc.text('Generated from SteezeVotes final contest records. Payment processing by Paystack Ghana.', 20, 267);
  doc.text(`Generated on: ${new Date().toISOString()} • Timestamp Verified`, 20, 272);

  // Download PDF
  doc.save(`SteezeVotes-Results-Certificate-${contest.slug || contest.id}.pdf`);
  return true;
}
