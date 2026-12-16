	$(document).ready(function() {
 		// (removed) DataTables auto-init on #dataTables-example: these tables are rendered and paginated by React, DataTables added no UI to them, and it
 		// mutated the table before React hydrated (hydration warning) and crashed on the 'Loading...' row.
 	});
 

 
 	var handleDataTableButtons = function() {
 			"use strict";
 			0 !== $(".datatable-buttons").length && $(".datatable-buttons").DataTable({
 				"iDisplayLength": 25,

 				dom: "Bfrtip",
 				buttons: [{
 					extend: "copy",
 					className: "btn-sm"
 				}, {
 					extend: "csv",
 					className: "btn-sm"
 				}, {
 					extend: "excel",
 					className: "btn-sm"
 				}, {
 					extend: "pdf",
 					className: "btn-sm"
 				}, {
 					extend: "print",
 					className: "btn-sm"
 				}],
 				responsive: !0
 			})
 		},
 		TableManageButtons = function() {
 			"use strict";
 			return {
 				init: function() {
 					handleDataTableButtons()
 				}
 			}
 		}();



 	var handleCartButtons = function() {
 			"use strict";
 			0 !== $(".cart-buttons").length && $(".cart-buttons").DataTable({
 				"iDisplayLength": 25,

 				dom: "Bfrtip",
 				buttons: [{

 					text: 'Add to Cart',
 					action: function(e, dt, node, config) {
 						document.getElementById("addToCart").submit(); // Form submission
 					}
 				}]

 			})
 		},
 		cartButtons = function() {
 			"use strict";
 			return {
 				init: function() {
 					handleCartButtons()
 				}
 			}
 		}();
 
 	$(document).ready(function() {

 		// (removed) same for #datatable
 		$('#datatable-keytable').DataTable({
 			keys: true,

 		});
 		$('#datatable-responsive').DataTable();
 		$('#datatable-scroller').DataTable({
 			ajax: "js/datatables/json/scroller-demo.json",
 			deferRender: true,
 			scrollY: 380,
 			scrollCollapse: true,
 			scroller: true

 		});
 		var table = $('#datatable-fixed-header').DataTable({
 			fixedHeader: true
 		});



 	});

 	// (removed) TableManageButtons.init(): .datatable-buttons tables are React-owned; DataTables added no working UI and crashed on the "Loading..." row.
 	cartButtons.init();








	 $('body').on('hidden.bs.modal', '.modal', function() {
        $(this).removeData('bs.modal');
    });