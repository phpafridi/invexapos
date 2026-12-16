
//==========================================================
//  Time and Date Pickers
//==========================================================

$(function() {
    if ($.fn.timepicker) { $('.timepicker').timepicker(); }

    if ($.fn.datepicker) {  // the plugin is not loaded on the lightweight signup / account pages
        $('.datepicker').datepicker({
            autoclose: true,
            todayBtn: "linked"
        });

        $('.monthyear').datepicker({
            autoclose: true,
            startView: 1,
            format: 'yyyy-mm',
            minViewMode: 1
        });
        $('.years').datepicker({
            startView: 2,
            format: 'yyyy',
            minViewMode: 2,
            autoclose: true
        });
    }
});


//==========================================================
//  Tooltips icon
//==========================================================

$(function() {
    if ($.fn.tooltip) { $('[data-toggle="tooltip"]').tooltip() }
})

//==========================================================
//  Alert hide time set
//==========================================================

// Only alerts that ask for it (data-autohide) — never the app's own boxes. This used to fade out and DELETE every
// ".alert" on the page 3 s after load, including warning boxes drawn by React (the Return / Exchange window's notice,
// report messages, …). React then crashed ("This page couldn't load") the next time it updated the box it no longer had.
setTimeout(function() {
    $(".alert[data-autohide]").fadeOut("slow");
}, 3000);

//==========================================================
//  Select All Checkbox
//==========================================================

$(function() {

    $('#parent_present').on('change', function() {
        $('.child_present').prop('checked', $(this).prop('checked'));
    });
    $('.child_present').on('change', function() {
        $('#parent_present').prop($('.child_present:checked').length ? true : false);
    });
    $('#parent_absent').on('change', function() {
        $('.child_absent').prop('checked', $(this).prop('checked'));
    });
    $('.child_absent').on('change', function() {
        $('#parent_absent').prop($('.child_absent:checked').length ? true : false);
    });
});


//==========================================================
//  Print Area Select
//==========================================================
function print_invoice(printableArea) {

    var table = $('#dataTables-example').DataTable();
    table.destroy();

    //$('#dataTables-example').attr('id','none');
    var printContents = document.getElementById(printableArea).innerHTML;
    var originalContents = document.body.innerHTML;
    document.body.innerHTML = printContents;
    window.print();
    //$('table').attr('id','dataTables-example');
    location.reload(document.body.innerHTML = originalContents);
    //document.body.innerHTML = originalContents;
}
